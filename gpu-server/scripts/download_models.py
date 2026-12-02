"""Descarga una sola vez los pesos de los modelos al volumen /models (~2.6 GB).

    docker compose run --rm -e HF_HUB_OFFLINE=0 ia python scripts/download_models.py

Después el servidor arranca sin internet (HF_HUB_OFFLINE=1) y siempre con estas mismas versiones.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from huggingface_hub import hf_hub_download  # noqa: E402

# Versiones fijas de Hugging Face (las que se probaron).
VTON_REPO, VTON_REVISION = "fashn-ai/fashn-vton-1.5", "7720683168567eb5a2a4c67f15116c6e29c83ded"
DWPOSE_REPO, DWPOSE_REVISION = "fashn-ai/DWPose", "548b5df25b84d9f4aac0611dfa1c2a7a12f15571"


def main() -> None:
    if os.environ.get("HF_HUB_OFFLINE", "0") not in ("0", "", "false"):
        sys.exit("Corre esto con -e HF_HUB_OFFLINE=0 para poder descargar.")
    weights = os.environ.get("WEIGHTS_DIR", "/models/vton")
    os.makedirs(os.path.join(weights, "dwpose"), exist_ok=True)

    print("1/4 FASHN VTON v1.5 (~2 GB)…", flush=True)
    hf_hub_download(VTON_REPO, "model.safetensors", revision=VTON_REVISION, local_dir=weights)
    print("2/4 DWPose (postura)…", flush=True)
    for name in ("yolox_l.onnx", "dw-ll_ucoco_384.onnx"):
        hf_hub_download(DWPOSE_REPO, name, revision=DWPOSE_REVISION, local_dir=os.path.join(weights, "dwpose"))
    print("3/4 Parser de cuerpo de FASHN (~244 MB)…", flush=True)
    from fashn_human_parser import FashnHumanParser

    FashnHumanParser(device="cpu")
    print("4/4 FashionSigLIP (huellas de estilo, ~800 MB)…", flush=True)
    from app.embeddings import FashionSigLIP

    FashionSigLIP("cpu")
    print(f"Listo. Pesos del try-on en {weights}; el resto en la caché de Hugging Face ({os.environ.get('HF_HOME', '~/.cache/huggingface')}).")


if __name__ == "__main__":
    main()
