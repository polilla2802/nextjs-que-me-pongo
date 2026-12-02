"""Fase A: ¿qué tan bien viste FASHN VTON v1.5 en tu PC?

Prueba cada combinación de pasos y tipo de foto, encadena las prendas como lo hace la app (cada prenda usa
el resultado anterior), mide segundos y VRAM, y guarda las imágenes y una hoja de contacto en out/.

    docker compose run --rm ia python scripts/compare_tryon.py \\
        --person samples/yo.jpg --garment samples/sudadera.jpg:tops

    # Un outfit (superior y luego inferior), solo con 30 pasos:
    docker compose run --rm ia python scripts/compare_tryon.py \\
        --person samples/yo.jpg --garment samples/playera.jpg:tops --garment samples/jeans.jpg:bottoms --steps 30
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from PIL import Image, ImageDraw  # noqa: E402

from app.images import open_image  # noqa: E402

CATEGORIES = ("tops", "bottoms", "one-pieces")
THUMB_HEIGHT = 432


def parse_garment(value: str) -> tuple[Path, str]:
    path, _, category = value.rpartition(":")
    if not path or category not in CATEGORIES:
        raise argparse.ArgumentTypeError(f"usa ruta:categoría con categoría en {', '.join(CATEGORIES)} (recibí {value!r})")
    return Path(path), category


def thumb(image: Image.Image) -> Image.Image:
    width = round(image.width * THUMB_HEIGHT / image.height)
    return image.resize((width, THUMB_HEIGHT), Image.Resampling.LANCZOS)


def contact_sheet(columns: list[tuple[str, Image.Image]]) -> Image.Image:
    thumbs = [(label, thumb(image)) for label, image in columns]
    sheet = Image.new("RGB", (sum(image.width for _, image in thumbs) + 12 * (len(thumbs) + 1), THUMB_HEIGHT + 48), "white")
    draw = ImageDraw.Draw(sheet)
    x = 12
    for label, image in thumbs:
        sheet.paste(image, (x, 36))
        draw.text((x, 12), label, fill="black")
        x += image.width + 12
    return sheet


def main() -> None:
    parser = argparse.ArgumentParser(description="Prueba de calidad de FASHN VTON v1.5 (fase A)")
    parser.add_argument("--person", type=Path, required=True, help="foto de cuerpo completo")
    parser.add_argument("--garment", type=parse_garment, action="append", required=True, help="ruta:categoría, en orden")
    parser.add_argument("--steps", type=int, nargs="+", default=[20, 30, 50])
    parser.add_argument("--photo-types", nargs="+", default=["flat-lay", "model"], choices=["flat-lay", "model"])
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--weights-dir", default=os.environ.get("WEIGHTS_DIR", "/models/vton"))
    parser.add_argument("--out", type=Path, default=Path("out"))
    args = parser.parse_args()

    import torch
    from fashn_vton import TryOnPipeline

    args.out.mkdir(parents=True, exist_ok=True)
    person = open_image(args.person.read_bytes())
    garments = [(path, category, open_image(path.read_bytes())) for path, category in args.garment]

    started = time.perf_counter()
    pipeline = TryOnPipeline(weights_dir=args.weights_dir)
    load_seconds = time.perf_counter() - started
    gpu = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU"
    print(f"Modelo cargado en {load_seconds:.1f} s en {gpu}\n")

    results = []
    columns: list[tuple[str, Image.Image]] = [("tu foto", person)] + [(f"{c}: {p.name}", g) for p, c, g in garments]
    for photo_type in args.photo_types:
        for steps in args.steps:
            current = person
            per_garment = []
            torch.cuda.reset_peak_memory_stats() if torch.cuda.is_available() else None
            for index, (path, category, garment) in enumerate(garments, start=1):
                if torch.cuda.is_available():
                    torch.cuda.synchronize()
                tick = time.perf_counter()
                current = pipeline(
                    person_image=current,
                    garment_image=garment,
                    category=category,
                    garment_photo_type=photo_type,
                    num_timesteps=steps,
                    seed=args.seed,
                ).images[0]
                if torch.cuda.is_available():
                    torch.cuda.synchronize()
                seconds = time.perf_counter() - tick
                per_garment.append(round(seconds, 1))
                current.save(args.out / f"{photo_type}-{steps}pasos-{index}-{path.stem}.png")
            peak = torch.cuda.max_memory_allocated() / 2**20 if torch.cuda.is_available() else 0
            label = f"{photo_type} · {steps} pasos"
            columns.append((label, current))
            results.append(
                {"photoType": photo_type, "steps": steps, "secondsPerGarment": per_garment, "peakVramMB": round(peak), "size": current.size}
            )
            print(f"{label:24} {' + '.join(f'{s:.1f} s' for s in per_garment):>20}   VRAM máx {peak:6.0f} MB   {current.width}×{current.height}")

    contact_sheet(columns).save(args.out / "hoja-de-contacto.jpg", quality=90)
    (args.out / "resultados.json").write_text(
        json.dumps({"gpu": gpu, "loadSeconds": round(load_seconds, 1), "runs": results}, indent=2, ensure_ascii=False)
    )
    print(f"\nImágenes, hoja-de-contacto.jpg y resultados.json en {args.out.resolve()}")


if __name__ == "__main__":
    main()
