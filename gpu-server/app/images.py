"""Leer y escribir fotos con cuidado: solo JPEG, PNG o WebP, sin imágenes bomba y con la orientación correcta."""

from __future__ import annotations

import base64
import binascii
import re
import warnings
from io import BytesIO

from PIL import Image, ImageOps, UnidentifiedImageError

from .errors import ServiceError

# Más de ~40 MP se considera una imagen bomba (las fotos de la app pesan 1–2 MP).
Image.MAX_IMAGE_PIXELS = 40_000_000
ALLOWED_FORMATS = frozenset({"JPEG", "PNG", "WEBP"})
# El try-on trabaja a 864 px y las huellas a 224 px: más grande solo gasta memoria.
MAX_SIDE = 2048
_DATA_URI_PREFIX = re.compile(r"^data:image/(?:jpeg|jpg|png|webp);base64,", re.IGNORECASE)


def decode_base64_image(value: str) -> bytes:
    """Acepta un data URI (`data:image/jpeg;base64,…`) o base64 a secas."""
    payload = _DATA_URI_PREFIX.sub("", value.strip(), count=1)
    try:
        return base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError) as error:
        raise ServiceError(400, "BAD_IMAGE", "Una de las imágenes no viene en base64 válido.") from error


def open_image(data: bytes) -> Image.Image:
    if not data:
        raise ServiceError(400, "BAD_IMAGE", "La imagen llegó vacía.")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(data)) as probe:
                if probe.format not in ALLOWED_FORMATS:
                    raise ServiceError(415, "UNSUPPORTED_IMAGE", "Solo se aceptan fotos JPEG, PNG o WebP.")
                probe.verify()
            image = Image.open(BytesIO(data))
            image = ImageOps.exif_transpose(image)
            image = image.convert("RGB")
    except ServiceError:
        raise
    except (
        UnidentifiedImageError,
        OSError,
        SyntaxError,
        ValueError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
    ) as error:
        raise ServiceError(400, "BAD_IMAGE", "No se pudo leer una de las imágenes.") from error
    if max(image.size) > MAX_SIDE:
        image.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
    return image


def to_jpeg_data_uri(image: Image.Image, quality: int = 92) -> str:
    buffer = BytesIO()
    image.convert("RGB").save(buffer, format="JPEG", quality=quality, optimize=True)
    return "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")
