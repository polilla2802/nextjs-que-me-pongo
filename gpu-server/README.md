# Servidor de IA en tu PC

Corre en tu PC con la RTX 4070 y le da a la app dos cosas:

- **Huellas de estilo** con FashionSigLIP (fp32, en CPU): parecidas, búsqueda por estilo y afinidad para La Cabina.
- **Try-on de ropa** con FASHN VTON v1.5 (en la GPU): el motor «En tu PC» del probador, sin pagar créditos.

```
App (Next) ── HTTPS + token de Cloudflare Access + GPU_SERVER_TOKEN ──► Cloudflare (ia.tudominio.com)
                                                                            │ túnel de salida
                                              tu PC: Windows → WSL2 → Docker ┴─ cloudflared ─► ia (este servidor)
```

- No se abre ningún puerto en tu módem: el túnel sale desde tu PC.
- El servidor no sabe quién eres: recibe fotos, no tokens de Firebase, correos ni URLs. No guarda nada en disco; los resultados viven 15 min en RAM.
- El modelo del try-on suelta la VRAM tras 15 min sin uso, para que puedas jugar.

**Límites de FASHN VTON v1.5:** solo ropa (superior, inferior y una pieza; la chamarra cuenta como superior), sin instrucciones de texto y a 576×864. Calzado, gorras y la mejor calidad siguen en FASHN (de pago), si tú lo eliges en la app.

## 1. Prepara Windows (una vez)

1. **Driver de NVIDIA:** instala el más reciente (Game Ready o Studio). CUDA 13 pide la serie 580 o más nueva.
2. **WSL2 con Ubuntu:** en PowerShell como administrador:
   ```powershell
   wsl --install -d Ubuntu-24.04
   ```
   Con 16 GB de RAM, dale a WSL espacio para cargar el modelo. Crea `%UserProfile%\.wslconfig` con:
   ```ini
   [wsl2]
   memory=12GB
   swap=16GB
   ```
   y reinicia WSL con `wsl --shutdown`.
3. **Docker Desktop** (gratis para uso personal):
   - Settings → General: activa «Use the WSL 2 based engine» y «Start Docker Desktop when you sign in».
   - Settings → Resources → WSL integration: activa **Ubuntu-24.04**.
   - Comprueba que Docker ve la GPU, desde Ubuntu:
     ```bash
     docker run --rm -it --gpus=all nvcr.io/nvidia/k8s/cuda-sample:nbody nbody -gpu -benchmark
     ```
     Debe mencionar tu «NVIDIA GeForce RTX 4070».

## 2. Código, token y modelos

Todo esto va **dentro de Ubuntu** (en `~/`, no en `/mnt/c`: ahí todo es mucho más lento).

```bash
git clone https://github.com/polilla2802/nextjs-que-me-pongo.git
cd nextjs-que-me-pongo/gpu-server
cp .env.example .env
openssl rand -hex 32        # copia el resultado en GPU_SERVER_TOKEN dentro de .env
nano .env

docker compose build        # la primera vez tarda (~10 GB: CUDA + PyTorch)
docker compose run --rm -e HF_HUB_OFFLINE=0 ia python scripts/download_models.py   # ~2.6 GB, una vez
```

## 3. Fase A: prueba de calidad

Copia a `samples/` tu foto de cuerpo completo y fotos de prendas (git las ignora). Desde Windows, la carpeta se abre con `explorer.exe samples`.

```bash
# Una prenda, todas las combinaciones (20/30/50 pasos × flat-lay/model):
docker compose run --rm ia python scripts/compare_tryon.py \
  --person samples/yo.jpg --garment samples/sudadera.jpg:tops

# Un outfit encadenado como en la app (superior y luego inferior), solo con 30 pasos:
docker compose run --rm ia python scripts/compare_tryon.py \
  --person samples/yo.jpg --garment samples/playera.jpg:tops --garment samples/jeans.jpg:bottoms --steps 30
```

Abre `out/` (`explorer.exe out`). Ahí quedan las imágenes, `hoja-de-contacto.jpg` y `resultados.json` con los segundos por prenda y la VRAM. Pásame esos dos archivos para decidir pasos y tipo de foto (`TRYON_STEPS` y `TRYON_GARMENT_PHOTO_TYPE` en `.env`).

## 4. Arrancar y probar sin túnel

```bash
docker compose -f compose.yaml -f compose.local.yaml up -d ia
docker compose logs -f ia            # espera «listo (modelos reales)»; Ctrl+C para salir de los logs
TOKEN=$(grep ^GPU_SERVER_TOKEN .env | cut -d= -f2)
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8000/health
```

`compose.local.yaml` solo publica el servidor en `127.0.0.1` (tu PC), no en tu red.

## 5. Túnel de Cloudflare y Access

En el panel de **Cloudflare Zero Trust** (con tu cuenta donde está tu dominio):

1. **Túnel:** Networks → Tunnels → Create a tunnel → Cloudflared. Nómbralo `que-me-pongo-ia`.
   - Copia el token (el texto largo después de `--token`) en `gpu-server/.env.tunnel`:
     ```
     TUNNEL_TOKEN=eyJ...
     ```
   - Public hostname: subdominio `ia`, tu dominio, servicio **HTTP** a `ia:8000`.
2. **Token de servicio:** Access → Service Auth (o «Service credentials») → Create Service Token. Guarda el **Client ID** y el **Client Secret**: el secreto solo se muestra una vez.
3. **Aplicación de Access:** Access → Applications → Add an application → Self-hosted, dominio `ia.<tu dominio>`. Política con acción **Service Auth** que incluya el token de servicio del paso 2. Sin ese token, Cloudflare rechaza la petición antes de llegar a tu PC.
4. Arranca todo (ya sin `compose.local.yaml`):
   ```bash
   docker compose down
   docker compose --profile tunnel up -d
   ```
5. Pruébalo desde cualquier lugar:
   ```bash
   curl -s -o /dev/null -w "%{http_code}\n" https://ia.tudominio.com/health          # 403: Access lo frena
   curl -s https://ia.tudominio.com/health \
     -H "CF-Access-Client-Id: <client id>" -H "CF-Access-Client-Secret: <client secret>" \
     -H "Authorization: Bearer <GPU_SERVER_TOKEN>"                                    # {"ok":true,…}
   ```
6. En los `.env` de la app (`.env.development` y `.env.production`) pega:
   ```
   GPU_SERVER_URL=https://ia.tudominio.com
   GPU_SERVER_TOKEN=<el mismo de gpu-server/.env>
   GPU_SERVER_ACCESS_ID=<client id>
   GPU_SERVER_ACCESS_SECRET=<client secret>
   ```

## Día a día

- **Arranque solo:** Docker Desktop abre al iniciar sesión y los contenedores vuelven solos (`restart: unless-stopped`).
- **Jugar:** la VRAM se libera sola tras `IDLE_UNLOAD_MINUTES` (15) sin uso. Para apagarlo del todo: `docker compose stop`.
- **Ver qué pasa:** `docker compose logs -f ia` (nunca muestra fotos).
- **Actualizar:** `git pull && docker compose build && docker compose --profile tunnel up -d`.
- **Luz:** si la PC se suspende, la app lo detecta («Tu PC está apagada») y te ofrece FASHN con su costo. En Configuración → Sistema → Energía decide cuándo se suspende.

## Problemas comunes

| Síntoma | Qué hacer |
|---|---|
| `could not select device driver "nvidia"` o no aparece la GPU | Actualiza el driver de NVIDIA y revisa la integración de WSL en Docker Desktop |
| `CUDA driver version is insufficient` | El driver es viejo para CUDA 13: actualízalo |
| `GPU_OUT_OF_MEMORY` en la app | Hay un juego o app pesada usando la GPU: ciérrala e intenta de nuevo |
| El contenedor se reinicia al cargar el modelo | Falta RAM en WSL: revisa `.wslconfig` (paso 1) |
| La app dice 401 o «mal configurado» | `GPU_SERVER_TOKEN` no es igual en `gpu-server/.env` y en los `.env` de la app |
| La app dice 403 | Revisa el Client ID/Secret de Access y que la política sea «Service Auth» |

## Desarrollo (en la Mac)

El entorno de Python vive fuera del repo, para no llenar la carpeta de Next:

```bash
cd gpu-server
export UV_PROJECT_ENVIRONMENT=~/.venvs/que-me-pongo-ia
uv sync --extra embeddings
uv run pytest                                              # con modelos falsos, sin GPU
TEST_FASHION_SIGLIP=1 uv run pytest tests/test_embeddings_real.py -s   # FashionSigLIP real (~800 MB)
FAKE_MODELS=1 GPU_SERVER_TOKEN=$(openssl rand -hex 32) uv run uvicorn --factory app.main:create_app --port 8000
```

FASHN VTON no se instala en la Mac (depende de `onnxruntime-gpu`); en Docker sí, con `--extra vton`.
