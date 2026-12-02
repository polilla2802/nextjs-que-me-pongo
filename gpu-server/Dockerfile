# Servidor de IA de ¿Qué me pongo? para tu PC (RTX 4070).
# CUDA 13.0 + cuDNN 9: lo piden onnxruntime-gpu (DWPose, dentro de FASHN VTON) y PyTorch cu130.
FROM nvidia/cuda:13.0.3-cudnn-runtime-ubuntu24.04

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONPATH=/srv \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_INSTALL_DIR=/opt/python \
    UV_PYTHON_PREFERENCE=only-managed \
    HF_HOME=/models/hf \
    WEIGHTS_DIR=/models/vton

# OpenCV (lo usa FASHN VTON) necesita libGL y glib.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates libgl1 libglib2.0-0 \
 && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:0.13.12 /uv /usr/local/bin/uv

WORKDIR /srv
COPY pyproject.toml uv.lock ./
RUN uv python install 3.12 \
 && uv sync --frozen --no-dev --no-install-project --extra embeddings --extra vton

COPY app ./app
COPY scripts ./scripts

# Sin privilegios. "ubuntu" (UID 1000) coincide con tu usuario de WSL, así puede escribir en out/.
RUN mkdir -p /models /srv/out && chown -R ubuntu:ubuntu /models /srv/out
USER ubuntu
ENV PATH="/srv/.venv/bin:$PATH"

EXPOSE 8000
CMD ["uvicorn", "--factory", "app.main:create_app", "--host", "0.0.0.0", "--port", "8000", "--no-server-header"]
