"""Try-on con FASHN VTON v1.5 en la GPU. Se carga al usarse y se descarga tras un rato sin uso (para jugar)."""

from __future__ import annotations

import gc
import logging
import shutil
import subprocess
import threading
import time
from typing import Protocol

from PIL import Image, ImageDraw, ImageStat

log = logging.getLogger("gpu-server.tryon")

TRYON_MODEL = "fashn-vton-1.5"
CATEGORIES = ("tops", "bottoms", "one-pieces")


class TryOnEngine(Protocol):
    model: str

    @property
    def loaded(self) -> bool: ...

    def load(self) -> None: ...

    def run(
        self, person: Image.Image, garment: Image.Image, *, category: str, photo_type: str, steps: int, seed: int
    ) -> Image.Image: ...

    def unload_if_idle(self, idle_seconds: float) -> bool: ...

    def release(self) -> None: ...


class FashnVton:
    model = TRYON_MODEL

    def __init__(self, weights_dir: str, device: str | None = None) -> None:
        self._weights_dir = weights_dir
        self._device = device
        self._pipeline = None
        self._last_used = time.monotonic()
        self._lock = threading.RLock()

    @property
    def loaded(self) -> bool:
        return self._pipeline is not None

    def load(self) -> None:
        with self._lock:
            if self._pipeline is not None:
                return
            from fashn_vton import TryOnPipeline

            started = time.monotonic()
            self._pipeline = TryOnPipeline(weights_dir=self._weights_dir, device=self._device)
            self._last_used = time.monotonic()
            log.info("FASHN VTON v1.5 cargado en %.1f s", self._last_used - started)

    def run(
        self, person: Image.Image, garment: Image.Image, *, category: str, photo_type: str, steps: int, seed: int
    ) -> Image.Image:
        with self._lock:
            self.load()
            try:
                result = self._pipeline(
                    person_image=person,
                    garment_image=garment,
                    category=category,
                    garment_photo_type=photo_type,
                    num_samples=1,
                    num_timesteps=steps,
                    seed=seed,
                    segmentation_free=True,
                )
            finally:
                self._last_used = time.monotonic()
            return result.images[0]

    def unload_if_idle(self, idle_seconds: float) -> bool:
        with self._lock:
            if self._pipeline is None or idle_seconds <= 0 or time.monotonic() - self._last_used < idle_seconds:
                return False
            self.release()
            log.info("FASHN VTON v1.5 descargado de la GPU tras %.0f min sin uso", idle_seconds / 60)
            return True

    def release(self) -> None:
        with self._lock:
            self._pipeline = None
            gc.collect()
            try:
                import torch

                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
            except ImportError:
                pass


class FakeTryOn:
    """Simula el try-on (pinta un rectángulo del color de la prenda) para probar sin GPU."""

    model = "fake-tryon"

    def __init__(self, seconds: float = 1.0) -> None:
        self._seconds = seconds
        self._loaded = False

    @property
    def loaded(self) -> bool:
        return self._loaded

    def load(self) -> None:
        self._loaded = True

    def run(
        self, person: Image.Image, garment: Image.Image, *, category: str, photo_type: str, steps: int, seed: int
    ) -> Image.Image:
        self.load()
        time.sleep(self._seconds)
        color = tuple(int(channel) for channel in ImageStat.Stat(garment).mean[:3])
        output = person.copy()
        width, height = output.size
        top, bottom = {"tops": (0.25, 0.55), "bottoms": (0.5, 0.95)}.get(category, (0.25, 0.95))
        ImageDraw.Draw(output).rectangle(
            (int(width * 0.3), int(height * top), int(width * 0.7), int(height * bottom)), fill=color
        )
        return output

    def unload_if_idle(self, idle_seconds: float) -> bool:
        if not self._loaded or idle_seconds <= 0:
            return False
        self._loaded = False
        return True

    def release(self) -> None:
        self._loaded = False


def gpu_info() -> dict | None:
    """Nombre y VRAM de la GPU con nvidia-smi (no abre un contexto de CUDA en este proceso)."""
    if not shutil.which("nvidia-smi"):
        return None
    try:
        output = subprocess.run(
            ["nvidia-smi", "--query-gpu=name,memory.free,memory.total", "--format=csv,noheader,nounits"],
            capture_output=True,
            text=True,
            timeout=5,
            check=True,
        ).stdout
    except (subprocess.SubprocessError, OSError):
        return None
    first = output.strip().splitlines()[0] if output.strip() else ""
    parts = [part.strip() for part in first.split(",")]
    if len(parts) != 3:
        return None
    try:
        return {"name": parts[0], "vramFreeMB": int(parts[1]), "vramTotalMB": int(parts[2])}
    except ValueError:
        return None
