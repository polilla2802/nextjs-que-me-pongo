"""Servidor de IA de ¿Qué me pongo? que corre en tu PC.

Solo lo llama la app de Next (con GPU_SERVER_TOKEN) a través del túnel de Cloudflare. No sabe quién es la
persona: recibe fotos, no tokens de Firebase, correos ni URLs. Arranca con:

    uvicorn --factory app.main:create_app --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

import logging
import re
import secrets
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from starlette.exceptions import HTTPException as StarletteHTTPException

from .auth import check_token
from .config import Settings, load_settings
from .embeddings import Embedder, FakeEmbedder, FashionSigLIP
from .errors import ServiceError, error_body
from .images import decode_base64_image, open_image
from .jobs import JobQueue, TryOnInput
from .tryon import FakeTryOn, FashnVton, TryOnEngine, gpu_info

log = logging.getLogger("gpu-server")

IMAGE_TYPES = frozenset({"image/jpeg", "image/png", "image/webp"})
JOB_ID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


class TextEmbeddingRequest(BaseModel):
    text: str = Field(min_length=1, max_length=300)


class TryOnRequest(BaseModel):
    person: str = Field(min_length=1)
    garment: str = Field(min_length=1)
    category: Literal["tops", "bottoms", "one-pieces"]
    photoType: Literal["flat-lay", "model"] | None = None
    steps: int | None = Field(default=None, ge=10, le=60)
    seed: int | None = Field(default=None, ge=0, le=2**31 - 1)


def create_app(
    settings: Settings | None = None,
    *,
    embedder: Embedder | None = None,
    engine: TryOnEngine | None = None,
) -> FastAPI:
    settings = settings or load_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.embedder = embedder or (
            FakeEmbedder() if settings.fake_models else await run_in_threadpool(FashionSigLIP, settings.embeddings_device)
        )
        app.state.engine = engine or (
            FakeTryOn(settings.fake_tryon_seconds)
            if settings.fake_models
            else FashnVton(settings.weights_dir, settings.tryon_device)
        )
        if settings.preload_tryon:
            await run_in_threadpool(app.state.engine.load)
        app.state.jobs = JobQueue(
            app.state.engine,
            max_queue=settings.max_queue,
            result_ttl=settings.result_ttl_seconds,
            idle_unload_seconds=settings.idle_unload_minutes * 60,
        )
        app.state.jobs.start()
        log.info("listo (modelos %s)", "falsos" if settings.fake_models else "reales")
        try:
            yield
        finally:
            app.state.jobs.stop()

    app = FastAPI(title="¿Qué me pongo? · IA", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)

    @app.middleware("http")
    async def guard(request: Request, call_next):
        """Todo pide el token (también lo que no existe) y los POST deben decir cuánto pesan."""
        try:
            check_token(request.headers.get("authorization"), settings.token)
            if request.method == "POST":
                length = request.headers.get("content-length")
                if length is None:
                    raise ServiceError(411, "LENGTH_REQUIRED", "Falta el encabezado Content-Length.")
                if not length.isdigit() or int(length) > settings.max_body_bytes:
                    raise ServiceError(413, "TOO_LARGE", "La petición pesa demasiado.")
        except ServiceError as error:
            return JSONResponse(error_body(error.code, error.message), status_code=error.status)
        return await call_next(request)

    @app.exception_handler(ServiceError)
    async def service_error(_request: Request, error: ServiceError) -> JSONResponse:
        return JSONResponse(error_body(error.code, error.message), status_code=error.status)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_request: Request, _error: RequestValidationError) -> JSONResponse:
        return JSONResponse(error_body("BAD_REQUEST", "La petición no es válida."), status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_request: Request, error: StarletteHTTPException) -> JSONResponse:
        code = "NOT_FOUND" if error.status_code == 404 else "HTTP_ERROR"
        return JSONResponse(error_body(code, "No existe esa ruta." if code == "NOT_FOUND" else str(error.detail)), status_code=error.status_code)

    @app.get("/health")
    async def health(request: Request) -> dict:
        engine: TryOnEngine = request.app.state.engine
        return {
            "ok": True,
            "fake": settings.fake_models,
            "embeddings": {"version": request.app.state.embedder.version},
            "tryon": {"model": engine.model, "loaded": engine.loaded, "steps": settings.tryon_steps, **request.app.state.jobs.stats()},
            "gpu": await run_in_threadpool(gpu_info),
        }

    @app.post("/v1/embeddings/image")
    async def embed_image(request: Request) -> dict:
        content_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
        if content_type not in IMAGE_TYPES:
            raise ServiceError(415, "UNSUPPORTED_IMAGE", "Solo se aceptan fotos JPEG, PNG o WebP.")
        image = await run_in_threadpool(open_image, await request.body())
        embedder: Embedder = request.app.state.embedder
        return {"version": embedder.version, "vector": await run_in_threadpool(embedder.embed_image, image)}

    @app.post("/v1/embeddings/text")
    async def embed_text(request: Request, body: TextEmbeddingRequest) -> dict:
        text = " ".join(body.text.split())
        if not text:
            raise ServiceError(400, "BAD_REQUEST", "La búsqueda está vacía.")
        embedder: Embedder = request.app.state.embedder
        return {"version": embedder.version, "vector": await run_in_threadpool(embedder.embed_text, text)}

    @app.post("/v1/tryon", status_code=202)
    async def start_tryon(request: Request, body: TryOnRequest) -> dict:
        def decode() -> tuple:
            return open_image(decode_base64_image(body.person)), open_image(decode_base64_image(body.garment))

        person, garment = await run_in_threadpool(decode)
        job, position = request.app.state.jobs.submit(
            TryOnInput(
                person=person,
                garment=garment,
                category=body.category,
                photo_type=body.photoType or settings.tryon_photo_type,
                steps=body.steps or settings.tryon_steps,
                seed=body.seed if body.seed is not None else secrets.randbelow(2**31),
            )
        )
        return {"id": job.id, "status": job.status, "position": position, "model": request.app.state.engine.model}

    @app.get("/v1/tryon/{job_id}")
    async def tryon_status(request: Request, job_id: str) -> dict:
        snapshot = request.app.state.jobs.snapshot(job_id) if JOB_ID.match(job_id) else None
        if snapshot is None:
            raise ServiceError(404, "JOB_NOT_FOUND", "Ese trabajo ya no existe (¿se reinició el servidor de tu PC?).")
        return snapshot

    return app
