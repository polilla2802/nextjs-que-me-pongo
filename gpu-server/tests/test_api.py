from __future__ import annotations

import base64
import math
import time
from io import BytesIO

from fastapi.testclient import TestClient
from PIL import Image

from app.embeddings import FAKE_VERSION
from app.main import create_app

from .conftest import TOKEN, data_uri, image_bytes, make_settings


def wait_for(client: TestClient, job_id: str, timeout: float = 10) -> dict:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        body = client.get(f"/v1/tryon/{job_id}").json()
        if body["status"] in ("completed", "failed"):
            return body
        time.sleep(0.02)
    raise AssertionError("el trabajo no terminó")


def tryon_body(**overrides) -> dict:
    body = {
        "person": data_uri(image_bytes("#ffffff", (300, 450))),
        "garment": data_uri(image_bytes("#cc2222", (200, 200))),
        "category": "tops",
    }
    body.update(overrides)
    return body


class TestToken:
    def test_sin_token_o_con_token_equivocado_responde_401(self) -> None:
        with TestClient(create_app(make_settings())) as client:
            assert client.get("/health").status_code == 401
            response = client.get("/health", headers={"Authorization": "Bearer otro-token-que-no-es"})
            assert response.status_code == 401
            assert response.json() == {"error": {"code": "UNAUTHORIZED", "message": "El token del servidor no es válido."}}
            # Ni siquiera las rutas que no existen se revelan sin token.
            assert client.get("/no-existe").status_code == 401

    def test_con_token_responde_y_no_publica_documentacion(self, client: TestClient) -> None:
        health = client.get("/health").json()
        assert health["ok"] is True
        assert health["fake"] is True
        assert health["embeddings"]["version"] == FAKE_VERSION
        assert health["tryon"] == {"model": "fake-tryon", "loaded": False, "steps": 30, "queued": 0, "processing": False}
        for path in ("/docs", "/redoc", "/openapi.json"):
            assert client.get(path).status_code == 404
        assert client.get("/no-existe").json()["error"]["code"] == "NOT_FOUND"


class TestLimites:
    def test_post_sin_content_length_o_muy_pesado(self) -> None:
        with TestClient(create_app(make_settings(max_body_bytes=1024))) as client:
            headers = {"Authorization": f"Bearer {TOKEN}", "Content-Type": "image/png"}
            big = client.post("/v1/embeddings/image", content=b"x" * 2048, headers=headers)
            assert big.status_code == 413

            def chunks():
                yield b"x"

            chunked = client.post("/v1/embeddings/image", content=chunks(), headers=headers)
            assert chunked.status_code == 411


class TestHuellas:
    def test_foto_devuelve_vector_normalizado_de_768(self, client: TestClient) -> None:
        response = client.post("/v1/embeddings/image", content=image_bytes(), headers={"Content-Type": "image/png"})
        assert response.status_code == 200
        body = response.json()
        assert body["version"] == FAKE_VERSION
        assert len(body["vector"]) == 768
        assert math.isclose(math.sqrt(sum(v * v for v in body["vector"])), 1.0, rel_tol=1e-6)
        # Misma foto, misma huella.
        again = client.post("/v1/embeddings/image", content=image_bytes(), headers={"Content-Type": "image/png"})
        assert again.json()["vector"] == body["vector"]

    def test_foto_invalida_o_de_otro_tipo(self, client: TestClient) -> None:
        assert client.post("/v1/embeddings/image", content=b"no soy foto", headers={"Content-Type": "image/png"}).status_code == 400
        gif = client.post("/v1/embeddings/image", content=image_bytes(fmt="GIF"), headers={"Content-Type": "image/png"})
        assert gif.status_code == 415
        wrong_type = client.post("/v1/embeddings/image", content=image_bytes(), headers={"Content-Type": "text/plain"})
        assert wrong_type.status_code == 415

    def test_texto(self, client: TestClient) -> None:
        body = client.post("/v1/embeddings/text", json={"text": "  elegant   dinner outfit "}).json()
        assert len(body["vector"]) == 768
        same = client.post("/v1/embeddings/text", json={"text": "elegant dinner outfit"}).json()
        assert same["vector"] == body["vector"]
        assert client.post("/v1/embeddings/text", json={"text": "   "}).status_code == 400
        assert client.post("/v1/embeddings/text", json={"text": "x" * 301}).status_code == 400
        assert client.post("/v1/embeddings/text", json={}).json()["error"]["code"] == "BAD_REQUEST"


class TestTryOn:
    def test_inicia_y_consulta_hasta_tener_la_imagen(self, client: TestClient) -> None:
        start = client.post("/v1/tryon", json=tryon_body(seed=7))
        assert start.status_code == 202
        started = start.json()
        assert started["status"] == "in_queue"
        assert started["model"] == "fake-tryon"
        assert started["position"] >= 1
        done = wait_for(client, started["id"])
        assert done["status"] == "completed"
        assert done["seed"] == 7
        assert done["image"].startswith("data:image/jpeg;base64,")
        result = Image.open(BytesIO(base64.b64decode(done["image"].split(",", 1)[1])))
        assert result.size == (300, 450)
        assert client.get("/health").json()["tryon"]["loaded"] is True

    def test_acepta_base64_sin_prefijo_y_rechaza_lo_invalido(self, client: TestClient) -> None:
        raw = base64.b64encode(image_bytes("#00aa00")).decode()
        assert client.post("/v1/tryon", json=tryon_body(garment=raw)).status_code == 202
        assert client.post("/v1/tryon", json=tryon_body(garment="%%%")).json()["error"]["code"] == "BAD_IMAGE"
        assert client.post("/v1/tryon", json=tryon_body(category="footwear")).status_code == 400
        assert client.post("/v1/tryon", json=tryon_body(steps=200)).status_code == 400

    def test_trabajo_desconocido(self, client: TestClient) -> None:
        response = client.get("/v1/tryon/no-existe-este-id")
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "JOB_NOT_FOUND"
        assert client.get("/v1/tryon/..%2F..%2Fetc").status_code == 404

    def test_fila_llena(self) -> None:
        with TestClient(create_app(make_settings(max_queue=1, fake_tryon_seconds=0.5))) as client:
            client.headers.update({"Authorization": f"Bearer {TOKEN}"})
            assert client.post("/v1/tryon", json=tryon_body()).status_code == 202  # se procesa
            time.sleep(0.1)
            assert client.post("/v1/tryon", json=tryon_body()).status_code == 202  # espera en fila
            busy = client.post("/v1/tryon", json=tryon_body())
            assert busy.status_code == 503
            assert busy.json()["error"]["code"] == "BUSY"
