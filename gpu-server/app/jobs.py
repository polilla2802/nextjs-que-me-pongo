"""Fila de try-ons: una prenda a la vez en la GPU. Los resultados viven poco tiempo en RAM y nunca tocan el disco."""

from __future__ import annotations

import logging
import secrets
import threading
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from PIL import Image

from .errors import ServiceError
from .images import to_jpeg_data_uri
from .tryon import TryOnEngine

log = logging.getLogger("gpu-server.jobs")

JobStatus = Literal["in_queue", "processing", "completed", "failed"]
# Cada cuánto revisa el trabajador si ya puede descargar el modelo de la GPU.
IDLE_CHECK_SECONDS = 30.0


@dataclass
class TryOnInput:
    person: Image.Image
    garment: Image.Image
    category: str
    photo_type: str
    steps: int
    seed: int


@dataclass
class Job:
    id: str
    created: float
    seed: int
    input: TryOnInput | None
    status: JobStatus = "in_queue"
    started: float | None = None
    finished: float | None = None
    image: str | None = None
    error_code: str | None = None
    error_message: str | None = None


def describe_failure(error: Exception) -> tuple[str, str]:
    """Código y mensaje (en español) de un error inesperado del modelo."""
    if isinstance(error, ServiceError):
        return error.code, error.message
    if type(error).__name__ == "OutOfMemoryError" or "out of memory" in str(error).lower():
        return (
            "GPU_OUT_OF_MEMORY",
            "La GPU de tu PC se quedó sin memoria. Cierra juegos o apps pesadas e intenta de nuevo.",
        )
    return "TRYON_FAILED", "Tu PC no pudo generar la imagen. Intenta de nuevo."


class JobQueue:
    def __init__(
        self,
        engine: TryOnEngine,
        *,
        max_queue: int,
        result_ttl: float,
        idle_unload_seconds: float,
        clock: Callable[[], float] = time.monotonic,
        idle_check_seconds: float = IDLE_CHECK_SECONDS,
    ) -> None:
        self._engine = engine
        self._max_queue = max_queue
        self._ttl = result_ttl
        self._idle_unload = idle_unload_seconds
        self._idle_check = idle_check_seconds
        self._clock = clock
        self._jobs: dict[str, Job] = {}
        self._queue: deque[str] = deque()
        self._processing: str | None = None
        self._cond = threading.Condition()
        self._stopped = False
        self._thread = threading.Thread(target=self._work, name="tryon-worker", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        with self._cond:
            self._stopped = True
            self._cond.notify_all()
        if self._thread.is_alive():
            self._thread.join(timeout=5)

    def submit(self, data: TryOnInput) -> tuple[Job, int]:
        with self._cond:
            self._purge()
            if len(self._queue) >= self._max_queue:
                raise ServiceError(503, "BUSY", "Tu PC ya tiene varias prendas en fila. Intenta en un minuto.")
            job = Job(id=secrets.token_urlsafe(18), created=self._clock(), seed=data.seed, input=data)
            self._jobs[job.id] = job
            self._queue.append(job.id)
            self._cond.notify_all()
            return job, self._position(job.id)

    def snapshot(self, job_id: str) -> dict | None:
        with self._cond:
            self._purge()
            job = self._jobs.get(job_id)
            if job is None:
                return None
            body: dict = {"id": job.id, "status": job.status, "seed": job.seed}
            if job.status == "in_queue":
                body["position"] = self._position(job.id)
            elif job.status == "processing":
                # La primera prenda después de un rato espera a que el modelo suba a la GPU.
                body["loadingModel"] = not self._engine.loaded
            elif job.status == "completed":
                body["image"] = job.image
                body["seconds"] = round((job.finished or 0) - (job.started or 0), 1)
            else:
                body["error"] = {"code": job.error_code, "message": job.error_message}
            return body

    def stats(self) -> dict:
        with self._cond:
            return {"queued": len(self._queue), "processing": self._processing is not None}

    def _position(self, job_id: str) -> int:
        """Lugar en la fila contando la prenda que se está haciendo (1 = sigue)."""
        return self._queue.index(job_id) + (2 if self._processing else 1)

    def _purge(self) -> None:
        now = self._clock()
        expired = [key for key, job in self._jobs.items() if job.finished is not None and now - job.finished > self._ttl]
        for key in expired:
            del self._jobs[key]

    def _next_job(self) -> Job | None:
        """Espera la siguiente prenda; mientras no haya, de vez en cuando descarga el modelo si lleva rato sin uso."""
        while True:
            with self._cond:
                if self._stopped:
                    return None
                if self._queue:
                    job = self._jobs[self._queue.popleft()]
                    job.status = "processing"
                    job.started = self._clock()
                    self._processing = job.id
                    return job
                self._cond.wait(timeout=self._idle_check)
                idle = not self._queue and not self._stopped
            if idle:
                try:
                    self._engine.unload_if_idle(self._idle_unload)
                except Exception:  # noqa: BLE001 — que un fallo al descargar no tumbe la fila
                    log.exception("no se pudo descargar el modelo")

    def _work(self) -> None:
        while True:
            job = self._next_job()
            if job is None:
                return
            data = job.input
            assert data is not None
            image: str | None = None
            code: str | None = None
            message: str | None = None
            try:
                output = self._engine.run(
                    data.person,
                    data.garment,
                    category=data.category,
                    photo_type=data.photo_type,
                    steps=data.steps,
                    seed=data.seed,
                )
                image = to_jpeg_data_uri(output)
            except Exception as error:  # noqa: BLE001 — cualquier fallo se reporta en el trabajo
                code, message = describe_failure(error)
                if code == "GPU_OUT_OF_MEMORY":
                    self._engine.release()
                if code == "TRYON_FAILED":
                    log.exception("falló el try-on %s", job.id)
                else:
                    log.warning("try-on %s: %s", job.id, code)
            with self._cond:
                job.status = "completed" if image else "failed"
                job.image = image
                job.error_code = code
                job.error_message = message
                job.finished = self._clock()
                job.input = None  # suelta las fotos de inmediato
                self._processing = None
            log.info("try-on %s %s en %.1f s", job.id, job.status, (job.finished or 0) - (job.started or 0))
