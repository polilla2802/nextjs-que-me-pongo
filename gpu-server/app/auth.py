"""El servidor solo responde a quien trae el token (la app de Next). Se compara en tiempo constante."""

from __future__ import annotations

import hmac

from .errors import ServiceError


def check_token(header: str | None, expected: str) -> None:
    if not header or not header.startswith("Bearer "):
        raise ServiceError(401, "UNAUTHORIZED", "Falta el token del servidor.")
    provided = header.removeprefix("Bearer ").strip()
    if not hmac.compare_digest(provided.encode(), expected.encode()):
        raise ServiceError(401, "UNAUTHORIZED", "El token del servidor no es válido.")
