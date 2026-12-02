from __future__ import annotations

import base64
from collections.abc import Iterator
from dataclasses import replace
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.config import Settings
from app.main import create_app

TOKEN = "t" * 40

BASE_SETTINGS = Settings(
    token=TOKEN,
    fake_models=True,
    weights_dir="/nonexistent",
    tryon_device=None,
    tryon_steps=30,
    tryon_photo_type="flat-lay",
    preload_tryon=False,
    idle_unload_minutes=15,
    max_queue=4,
    result_ttl_seconds=900,
    max_body_bytes=20 * 1024 * 1024,
    embeddings_device="cpu",
    fake_tryon_seconds=0.05,
)


def make_settings(**overrides) -> Settings:
    return replace(BASE_SETTINGS, **overrides)


def image_bytes(color: str = "#3b6fd8", size: tuple[int, int] = (120, 180), fmt: str = "PNG", **save) -> bytes:
    buffer = BytesIO()
    Image.new("RGB", size, color).save(buffer, format=fmt, **save)
    return buffer.getvalue()


def data_uri(data: bytes, mime: str = "image/png") -> str:
    return f"data:{mime};base64,{base64.b64encode(data).decode()}"


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(create_app(make_settings())) as test_client:
        test_client.headers.update({"Authorization": f"Bearer {TOKEN}"})
        yield test_client
