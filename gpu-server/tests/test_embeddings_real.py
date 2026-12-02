"""Prueba real de FashionSigLIP en fp32 (descarga ~800 MB la primera vez). No corre por defecto:

    TEST_FASHION_SIGLIP=1 uv run --extra embeddings pytest tests/test_embeddings_real.py -s
"""

from __future__ import annotations

import math
import os
import time
import urllib.request
from io import BytesIO

import pytest
from PIL import Image, ImageOps

pytestmark = pytest.mark.skipif(not os.environ.get("TEST_FASHION_SIGLIP"), reason="define TEST_FASHION_SIGLIP=1")

# La imagen de ejemplo del model card de Marqo (un hipopótamo con sombrero), la misma de la prueba de Node.
SAMPLE = "https://raw.githubusercontent.com/marqo-ai/marqo-FashionCLIP/main/docs/fashion-hippo.png"


def cosine(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b, strict=True))


def softmax(values: list[float]) -> list[float]:
    top = max(values)
    exps = [math.exp(value - top) for value in values]
    return [value / sum(exps) for value in exps]


def test_reproduce_el_model_card() -> None:
    from app.embeddings import EMBEDDING_VERSION, FashionSigLIP

    started = time.perf_counter()
    model = FashionSigLIP("cpu")
    load_seconds = time.perf_counter() - started

    with urllib.request.urlopen(SAMPLE, timeout=30) as response:  # noqa: S310 — URL fija de GitHub
        image = Image.open(BytesIO(response.read())).convert("RGB")

    tick = time.perf_counter()
    vector = model.embed_image(image)
    image_seconds = time.perf_counter() - tick
    labels = ["a hat", "a t-shirt", "shoes"]
    probs = softmax([100 * cosine(vector, model.embed_text(label)) for label in labels])

    flipped = cosine(vector, model.embed_image(ImageOps.mirror(image)))
    cropped = cosine(vector, model.embed_image(image.crop((40, 40, 440, 440))))
    blank = cosine(vector, model.embed_image(Image.new("RGB", (300, 300), "#3b6fd8")))
    # Solo informativo: con este hipopótamo "sun hat" y "a t-shirt" quedan casi empatados (~0.02).
    sun_hat = cosine(vector, model.embed_text("sun hat"))

    print({
        "version": EMBEDDING_VERSION,
        "loadSeconds": round(load_seconds, 1),
        "imageSeconds": round(image_seconds, 2),
        "probs": [round(p, 3) for p in probs],
        "flipped": round(flipped, 3),
        "cropped": round(cropped, 3),
        "blank": round(blank, 3),
        "sunHat": round(sun_hat, 3),
    })

    assert len(vector) == 768
    assert math.isclose(math.sqrt(sum(v * v for v in vector)), 1.0, rel_tol=1e-5)
    # Model card (fp32): [0.986, 0.008, 0.006].
    assert probs[0] > 0.95
    assert probs[0] > probs[1] > 0 and probs[0] > probs[2]
    assert flipped > 0.95
    assert flipped > blank and cropped > blank
