"""Huellas de estilo con FashionSigLIP (Marqo) en fp32 y en CPU: no compiten con el try-on por la GPU."""

from __future__ import annotations

import hashlib
import math
import struct
import threading
from typing import Protocol

from PIL import Image

EMBEDDING_MODEL = "Marqo/marqo-fashionSigLIP"
# Debe coincidir con FASHION_EMBEDDING_VERSION de la app (src/lib/embeddings.ts).
EMBEDDING_VERSION = f"{EMBEDDING_MODEL}@fp32"
EMBEDDING_DIMS = 768
# Las huellas falsas (pruebas) nunca coinciden con la versión de la app, así que nunca se guardan.
FAKE_VERSION = "fake-embeddings"


class Embedder(Protocol):
    version: str

    def embed_image(self, image: Image.Image) -> list[float]: ...

    def embed_text(self, text: str) -> list[float]: ...


class FashionSigLIP:
    """El modelo se carga una vez al arrancar (~1 s desde la caché) y cada huella tarda décimas de segundo."""

    version = EMBEDDING_VERSION

    def __init__(self, device: str = "cpu") -> None:
        import open_clip
        import torch

        self._torch = torch
        self._device = torch.device(device)
        model, _, preprocess = open_clip.create_model_and_transforms(f"hf-hub:{EMBEDDING_MODEL}")
        self._model = model.to(self._device).eval()
        self._preprocess = preprocess
        self._tokenizer = open_clip.get_tokenizer(f"hf-hub:{EMBEDDING_MODEL}")
        self._lock = threading.Lock()

    def embed_image(self, image: Image.Image) -> list[float]:
        with self._lock, self._torch.inference_mode():
            pixels = self._preprocess(image).unsqueeze(0).to(self._device)
            features = self._model.encode_image(pixels, normalize=True)
        return features[0].float().cpu().tolist()

    def embed_text(self, text: str) -> list[float]:
        with self._lock, self._torch.inference_mode():
            tokens = self._tokenizer([text]).to(self._device)
            features = self._model.encode_text(tokens, normalize=True)
        return features[0].float().cpu().tolist()


class FakeEmbedder:
    """Vectores deterministas y normalizados, para probar sin descargar el modelo."""

    version = FAKE_VERSION

    def embed_image(self, image: Image.Image) -> list[float]:
        return fake_vector(image.tobytes())

    def embed_text(self, text: str) -> list[float]:
        return fake_vector(text.encode("utf-8"))


def fake_vector(data: bytes, dims: int = EMBEDDING_DIMS) -> list[float]:
    values: list[float] = []
    seed = hashlib.sha256(data).digest()
    while len(values) < dims:
        seed = hashlib.sha256(seed).digest()
        for (number,) in struct.iter_unpack(">I", seed):
            values.append(number / 2**32 - 0.5)
    values = values[:dims]
    norm = math.sqrt(sum(value * value for value in values))
    return [value / norm for value in values]
