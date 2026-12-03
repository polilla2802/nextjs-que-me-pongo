"use client";

import { Check, Heart, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { cn } from "@/components/ui/cn";
import { GradeBadge } from "@/components/ui/grade-badge";
import { currentGarmentReview } from "@/lib/cabina/analysis";
import { costPerUse, describeTimesWorn, isNewGarment, isUnused } from "@/lib/closet/stats";
import { formatMXN } from "@/lib/format";
import { COLOR_FAMILY_INFO } from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import { GarmentPhoto } from "./garment-photo";

type Props = {
  garment: Garment;
  today: string;
  isTopWorn: boolean;
  inTray: boolean;
  onToggleTray: () => void;
  onToggleFavorite: () => void;
};

/** Tarjeta de producto de la tienda: foto 3:4, insignias, uso, precio y botón "+ outfit". */
export function GarmentCard({ garment, today, isTopWorn, inTray, onToggleTray, onToggleFavorite }: Props) {
  const href = `/closet/${garment.id}`;
  const cost = costPerUse(garment);
  const [cover, second] = garment.photos;
  const dots = garment.colors.length
    ? garment.colors.slice(0, 3).map((color) => color.hex)
    : garment.colorFamilies.map((family) => COLOR_FAMILY_INFO[family].hex);
  const sizes = "(min-width: 1280px) 22vw, (min-width: 640px) 30vw, 48vw";
  // La calificación del estilista, si su análisis corresponde a la prenda como está ahora (como en la tarjeta del outfit).
  const review = useMemo(() => currentGarmentReview(garment), [garment]);

  return (
    <article className="flex flex-col gap-2">
      <div className="group relative aspect-3/4 overflow-hidden bg-surface">
        <Link href={href} aria-label={garment.name} className="absolute inset-0">
          <GarmentPhoto
            src={cover.thumbUrl}
            alt=""
            width={cover.width}
            height={cover.height}
            sizes={sizes}
            className={cn(!second && "transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none")}
          />
          {/* Como en la tienda: al pasar el mouse se ve la segunda foto (p. ej. la espalda). */}
          {second && (
            <GarmentPhoto
              src={second.thumbUrl}
              alt=""
              width={second.width}
              height={second.height}
              sizes={sizes}
              className="bg-surface opacity-0 transition-opacity duration-300 group-hover:opacity-100 motion-reduce:transition-none"
            />
          )}
        </Link>

        <div className="pointer-events-none absolute left-2 top-2 flex flex-col items-start gap-1">
          {isTopWorn && (
            <span className="bg-accent px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-paper">#1 Más usada</span>
          )}
          {isNewGarment(garment, today) && (
            <span className="bg-ink px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-paper">Nueva</span>
          )}
          {garment.archived && (
            <span className="bg-paper px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">Archivada</span>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleFavorite}
          aria-pressed={garment.favorite}
          aria-label={garment.favorite ? `Quitar ${garment.name} de favoritas` : `Marcar ${garment.name} como favorita`}
          className="absolute right-2 top-2 flex size-8 items-center justify-center rounded-full bg-paper/90 shadow-sm hover:bg-paper"
        >
          <Heart
            className={cn("size-4", garment.favorite ? "fill-accent text-accent" : "text-ink")}
            strokeWidth={garment.favorite ? 2 : 1.8}
          />
        </button>

        {dots.length > 0 && (
          <div className={cn("pointer-events-none absolute right-2 flex gap-1", isUnused(garment, today) ? "bottom-8" : "bottom-2")}>
            {dots.map((hex, index) => (
              <span key={`${hex}-${index}`} className="size-3 rounded-full border border-white/80 shadow-sm" style={{ background: hex }} />
            ))}
          </div>
        )}

        {isUnused(garment, today) && (
          <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-ink/75 py-1 text-center text-[10px] font-semibold uppercase tracking-wide text-paper">
            Sin usar en 30 días
          </span>
        )}
      </div>

      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-1.5">
            <Link href={href} className="line-clamp-2 min-w-0 flex-1 text-sm leading-snug hover:underline sm:line-clamp-1">
              {garment.name}
            </Link>
            {review && <GradeBadge grade={review.grade} title={`Calificación del estilista: ${review.verdict}`} />}
          </div>
          <p className="text-xs text-muted">{describeTimesWorn(garment)}</p>
          {garment.priceMXN != null && (
            <p className="mt-0.5 text-sm font-bold text-accent">
              {formatMXN(garment.priceMXN)}
              {cost != null && <span className="ml-1 text-xs font-normal text-muted">· {formatMXN(cost)} por uso</span>}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onToggleTray}
          aria-pressed={inTray}
          aria-label={inTray ? `Quitar ${garment.name} de la charola` : `Agregar ${garment.name} a la charola`}
          title={inTray ? "En la charola" : "Agregar al outfit"}
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-full border transition-colors",
            inTray ? "border-ink bg-ink text-paper" : "border-ink/70 hover:bg-ink hover:text-paper",
          )}
        >
          {inTray ? <Check className="size-4" /> : <Plus className="size-4" />}
        </button>
      </div>
    </article>
  );
}
