from __future__ import annotations

import threading
import time

import pytest
from PIL import Image

from app.errors import ServiceError
from app.jobs import JobQueue, TryOnInput, describe_failure


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


class Engine:
    """Motor de prueba: se puede frenar con un evento y hacer fallar a voluntad."""

    model = "test"

    def __init__(self, fail: Exception | None = None) -> None:
        self.loaded = False
        self.fail = fail
        self.gate = threading.Event()
        self.gate.set()
        self.unload_calls: list[float] = []
        self.released = 0

    def load(self) -> None:
        self.loaded = True

    def run(self, person, garment, *, category, photo_type, steps, seed):
        self.gate.wait(timeout=5)
        if self.fail:
            raise self.fail
        self.loaded = True
        return person

    def unload_if_idle(self, idle_seconds: float) -> bool:
        self.unload_calls.append(idle_seconds)
        return False

    def release(self) -> None:
        self.released += 1
        self.loaded = False


def data(seed: int = 1) -> TryOnInput:
    image = Image.new("RGB", (60, 90), "white")
    return TryOnInput(person=image, garment=image, category="tops", photo_type="flat-lay", steps=30, seed=seed)


def wait_status(queue: JobQueue, job_id: str, status: str, timeout: float = 5) -> dict:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        snapshot = queue.snapshot(job_id)
        if snapshot and snapshot["status"] == status:
            return snapshot
        time.sleep(0.01)
    raise AssertionError(f"{job_id} no llegó a {status}: {queue.snapshot(job_id)}")


@pytest.fixture
def engine() -> Engine:
    return Engine()


def make_queue(engine: Engine, clock: Clock | None = None, **kwargs) -> JobQueue:
    options = {"max_queue": 4, "result_ttl": 60, "idle_unload_seconds": 900, "clock": clock or Clock(), "idle_check_seconds": 0.02}
    options.update(kwargs)
    queue = JobQueue(engine, **options)
    queue.start()
    return queue


def test_posiciones_en_la_fila_y_resultado(engine: Engine) -> None:
    engine.gate.clear()
    queue = make_queue(engine)
    try:
        first, position = queue.submit(data(1))
        assert position == 1
        wait_status(queue, first.id, "processing")
        second, position = queue.submit(data(2))
        assert position == 2  # una prenda delante (la que se está haciendo)
        assert queue.snapshot(second.id)["position"] == 2
        assert queue.stats() == {"queued": 1, "processing": True}
        engine.gate.set()
        done = wait_status(queue, first.id, "completed")
        assert done["image"].startswith("data:image/jpeg;base64,")
        assert done["seed"] == 1
        wait_status(queue, second.id, "completed")
    finally:
        queue.stop()


def test_avisa_cuando_el_modelo_se_esta_cargando(engine: Engine) -> None:
    engine.gate.clear()
    queue = make_queue(engine)
    try:
        job, _ = queue.submit(data())
        assert wait_status(queue, job.id, "processing")["loadingModel"] is True
        engine.loaded = True
        assert queue.snapshot(job.id)["loadingModel"] is False
        engine.gate.set()
    finally:
        queue.stop()


def test_las_fotos_se_sueltan_y_el_resultado_caduca(engine: Engine) -> None:
    clock = Clock()
    queue = make_queue(engine, clock, result_ttl=60)
    try:
        job, _ = queue.submit(data())
        wait_status(queue, job.id, "completed")
        assert job.input is None
        clock.now += 61
        assert queue.snapshot(job.id) is None
    finally:
        queue.stop()


def test_fila_llena(engine: Engine) -> None:
    engine.gate.clear()
    queue = make_queue(engine, max_queue=1)
    try:
        first, _ = queue.submit(data())
        wait_status(queue, first.id, "processing")
        queue.submit(data())
        with pytest.raises(ServiceError) as error:
            queue.submit(data())
        assert error.value.status == 503
        assert error.value.code == "BUSY"
        engine.gate.set()
    finally:
        queue.stop()


def test_fallo_del_modelo_queda_en_el_trabajo() -> None:
    engine = Engine(fail=RuntimeError("boom"))
    queue = make_queue(engine)
    try:
        job, _ = queue.submit(data())
        failed = wait_status(queue, job.id, "failed")
        assert failed["error"]["code"] == "TRYON_FAILED"
        assert engine.released == 0
    finally:
        queue.stop()


def test_sin_memoria_en_la_gpu_libera_el_modelo() -> None:
    class OutOfMemoryError(RuntimeError):
        pass

    engine = Engine(fail=OutOfMemoryError("CUDA out of memory"))
    queue = make_queue(engine)
    try:
        job, _ = queue.submit(data())
        failed = wait_status(queue, job.id, "failed")
        assert failed["error"]["code"] == "GPU_OUT_OF_MEMORY"
        assert engine.released == 1
    finally:
        queue.stop()


def test_sin_trabajo_revisa_si_descarga_el_modelo(engine: Engine) -> None:
    queue = make_queue(engine, idle_unload_seconds=900)
    try:
        deadline = time.monotonic() + 2
        while not engine.unload_calls and time.monotonic() < deadline:
            time.sleep(0.01)
        assert engine.unload_calls and engine.unload_calls[0] == 900
    finally:
        queue.stop()


def test_mensajes_de_error() -> None:
    assert describe_failure(ServiceError(400, "X", "y")) == ("X", "y")
    assert describe_failure(RuntimeError("CUDA out of memory. Tried to allocate"))[0] == "GPU_OUT_OF_MEMORY"
    assert describe_failure(ValueError("otra cosa"))[0] == "TRYON_FAILED"
