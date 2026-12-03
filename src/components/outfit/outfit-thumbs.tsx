"use client";

import { Sparkles } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { cn } from "@/components/ui/cn";
import { GradeBadge } from "@/components/ui/grade-badge";
import { currentReview } from "@/lib/cabina/analysis";
import { describeDaysAgo } from "@/lib/dates";
import { pluralize } from "@/lib/format";
import type { Garment } from "@/lib/schemas/garment";
import { outfitGarmentIds, type SavedOutfit } from "@/lib/schemas/outfit";
import type { TryOnRecord } from "@/lib/schemas/tryon";

type MosaicProps = {
  ids: ReadonlyArray<string>;
  byId: ReadonlyMap<string, Garment>;
  sizes: string;
  /** Llenar el contenedor (de alto fijo) en vez de dejar cada foto en 3:4. */
  fill?: boolean;
  className?: string;
};

/** Las fotos de las prendas de un outfit en mosaico: hasta 4, y la cuarta dice cuántas más lleva. */
export function OutfitMosaic({ ids, byId, sizes, fill = false, className }: MosaicProps) {
  const pieces = ids.map((id) => byId.get(id) ?? null);
  return (
    <div
      className={cn(
        "grid gap-1 bg-surface p-1",
        pieces.length > 1 ? "grid-cols-2" : "grid-cols-1",
        fill && "h-full",
        fill && pieces.length > 2 && "grid-rows-2",
        className,
      )}
    >
      {pieces.slice(0, 4).map((piece, index) => (
        <span key={ids[index]} className={cn("relative block overflow-hidden bg-paper", !fill && "aspect-3/4")}>
          {piece ? (
            <Image src={piece.photos[0].thumbUrl} alt="" fill unoptimized sizes={sizes} className="object-cover" />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center p-2 text-center text-xs text-muted">Prenda eliminada</span>
          )}
          {index === 3 && pieces.length > 4 && (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-ink/55 text-lg font-bold text-paper">
              +{pieces.length - 3}
            </span>
          )}
        </span>
      ))}
    </div>
  );
}

type MiniCardProps = {
  outfit: SavedOutfit;
  byId: ReadonlyMap<string, Garment>;
  /** La foto del probador que corresponde a sus prendas actuales, si hay. */
  cover: TryOnRecord | null;
  today: string;
};

/** Tarjeta chica de un outfit guardado (portada, nombre, calificación y uso) que lleva a su vista. */
export function OutfitMiniCard({ outfit, byId, cover, today }: MiniCardProps) {
  const analysis = currentReview(outfit, byId);
  const lastWorn = outfit.wornDates.at(-1);
  const sizes = "(min-width: 1024px) 10vw, (min-width: 640px) 16vw, 24vw";

  return (
    <Link href={`/outfits/${outfit.id}`} className="group flex flex-col gap-1.5">
      <div className="relative aspect-3/4 overflow-hidden bg-surface">
        {cover ? (
          <>
            <Image src={cover.image.thumbUrl} alt="" fill unoptimized sizes={sizes} className="object-cover" />
            <span className="pointer-events-none absolute left-1.5 top-1.5 flex items-center gap-1 bg-accent px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-paper">
              <Sparkles className="size-3" /> Así te queda
            </span>
          </>
        ) : (
          <OutfitMosaic ids={outfitGarmentIds(outfit.items)} byId={byId} sizes={sizes} fill />
        )}
      </div>
      <div className="flex items-start gap-1.5">
        <p className="line-clamp-2 min-w-0 flex-1 text-sm font-semibold leading-snug group-hover:underline">{outfit.title}</p>
        {analysis && <GradeBadge grade={analysis.grade} ok={analysis.rulesOk} title={`Calificación del estilista: ${analysis.verdict}`} />}
      </div>
      <p className="text-xs text-muted">
        {outfit.wornDates.length === 0
          ? "Aún no lo usas"
          : `Usado ${pluralize(outfit.wornDates.length, "vez", "veces")}${lastWorn && today ? `, la última ${describeDaysAgo(lastWorn, today)}` : ""}`}
      </p>
    </Link>
  );
}
