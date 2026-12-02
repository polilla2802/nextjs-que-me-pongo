from __future__ import annotations

import base64
import warnings
from io import BytesIO

import pytest
from PIL import Image

from app.errors import ServiceError
from app.images import MAX_SIDE, decode_base64_image, open_image, to_jpeg_data_uri

from .conftest import image_bytes


def test_respeta_la_orientacion_exif() -> None:
    # Foto de celular guardada "acostada" con la etiqueta de girarla 90°.
    exif = Image.Exif()
    exif[0x0112] = 6
    data = image_bytes(size=(200, 100), fmt="JPEG", exif=exif.tobytes())
    assert open_image(data).size == (100, 200)


def test_convierte_a_rgb_y_reduce_las_enormes() -> None:
    buffer = BytesIO()
    Image.new("RGBA", (MAX_SIDE * 2, 100), (255, 0, 0, 128)).save(buffer, format="PNG")
    image = open_image(buffer.getvalue())
    assert image.mode == "RGB"
    assert max(image.size) == MAX_SIDE


def test_rechaza_formatos_y_basura() -> None:
    with pytest.raises(ServiceError) as gif:
        open_image(image_bytes(fmt="GIF"))
    assert gif.value.status == 415
    for bad in (b"", b"no es imagen", image_bytes()[:50]):
        with pytest.raises(ServiceError) as error:
            open_image(bad)
        assert error.value.code == "BAD_IMAGE"


def test_rechaza_imagenes_bomba(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", 1000)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        with pytest.raises(ServiceError) as error:
            open_image(image_bytes(size=(40, 40)))
    assert error.value.code == "BAD_IMAGE"


def test_base64_con_y_sin_data_uri() -> None:
    data = image_bytes()
    encoded = base64.b64encode(data).decode()
    assert decode_base64_image(encoded) == data
    assert decode_base64_image(f"data:image/png;base64,{encoded}") == data
    assert decode_base64_image(f"  data:image/JPG;base64,{encoded}\n") == data
    with pytest.raises(ServiceError):
        decode_base64_image("data:image/png;base64,***")


def test_jpeg_de_salida() -> None:
    uri = to_jpeg_data_uri(Image.new("RGB", (10, 20), "blue"))
    assert uri.startswith("data:image/jpeg;base64,")
    assert Image.open(BytesIO(base64.b64decode(uri.split(",", 1)[1]))).size == (10, 20)
