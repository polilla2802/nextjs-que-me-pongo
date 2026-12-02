"""Configuración del servidor, desde variables de entorno (ver .env.example)."""

from __future__ import annotations

import os
from dataclasses import dataclass

MIN_TOKEN_LENGTH = 32
PHOTO_TYPES = ("flat-lay", "model")


def _bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name, "").strip().lower()
    if not raw:
        return default
    return raw in {"1", "true", "yes", "si", "sí"}


def _int(name: str, default: int, minimum: int, maximum: int) -> int:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    try:
        value = int(raw)
    except ValueError as error:
        raise RuntimeError(f"{name} debe ser un número entero") from error
    if not minimum <= value <= maximum:
        raise RuntimeError(f"{name} debe estar entre {minimum} y {maximum}")
    return value


def _float(name: str, default: float) -> float:
    raw = os.environ.get(name, "").strip()
    try:
        return float(raw) if raw else default
    except ValueError as error:
        raise RuntimeError(f"{name} debe ser un número") from error


@dataclass(frozen=True)
class Settings:
    token: str
    fake_models: bool
    weights_dir: str
    tryon_device: str | None
    tryon_steps: int
    tryon_photo_type: str
    preload_tryon: bool
    idle_unload_minutes: int
    max_queue: int
    result_ttl_seconds: int
    max_body_bytes: int
    embeddings_device: str
    fake_tryon_seconds: float


def load_settings() -> Settings:
    token = os.environ.get("GPU_SERVER_TOKEN", "").strip()
    if len(token) < MIN_TOKEN_LENGTH:
        raise RuntimeError(
            f"Falta GPU_SERVER_TOKEN o es muy corto (mínimo {MIN_TOKEN_LENGTH} caracteres). "
            "Genera uno con: openssl rand -hex 32"
        )
    photo_type = os.environ.get("TRYON_GARMENT_PHOTO_TYPE", "").strip() or "flat-lay"
    if photo_type not in PHOTO_TYPES:
        raise RuntimeError("TRYON_GARMENT_PHOTO_TYPE debe ser flat-lay o model")
    return Settings(
        token=token,
        fake_models=_bool("FAKE_MODELS", False),
        weights_dir=os.environ.get("WEIGHTS_DIR", "").strip() or "/models/vton",
        tryon_device=os.environ.get("TRYON_DEVICE", "").strip() or None,
        tryon_steps=_int("TRYON_STEPS", 30, 10, 60),
        tryon_photo_type=photo_type,
        preload_tryon=_bool("PRELOAD_TRYON", False),
        idle_unload_minutes=_int("IDLE_UNLOAD_MINUTES", 15, 0, 24 * 60),
        max_queue=_int("MAX_QUEUE", 4, 1, 20),
        result_ttl_seconds=_int("RESULT_TTL_SECONDS", 900, 60, 3600),
        max_body_bytes=_int("MAX_BODY_MB", 20, 1, 100) * 1024 * 1024,
        embeddings_device=os.environ.get("EMBEDDINGS_DEVICE", "").strip() or "cpu",
        fake_tryon_seconds=_float("FAKE_TRYON_SECONDS", 1.0),
    )
