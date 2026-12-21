"use client";

import { Check, Heart, Plus, WashingMachine } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type UIEvent } from "react";
import { cn } from "@/components/ui/cn";
import { GradeBadge } from "@/components/ui/grade-badge";
import { currentGarmentReview } from "@/lib/cabina/analysis";
import { inLaundry } from "@/lib/closet/laundry";
import { costPerUse, describeTimesWorn, isNewGarment, isUnused } from "@/lib/closet/stats";
import { formatMXN } from "@/lib/format";
import { RETIRE_DESTINATION_INFO, type Garment } from "@/lib/schemas/garment";
import { GarmentPhoto } from "./garment-photo";

type Props = {
  garment: Garment;
  today: string;
  isTopWorn: boolean;
  inTray: boolean;
  onToggleTray: () => void;
  onToggleFavorite: () => void;
  /** Es la única tarjeta y en el celular ocupa todo el ancho: usa las fotos grandes. */
  wide?: boolean;
};

/** Tarjeta de producto de la tienda: fotos 3:4, insignias, uso, precio y botón "+ outfit". */
export function GarmentCard({ garment, today, isTopWorn, inTray, onToggleTray, onToggleFavorite, wide = false }: Props) {
  const href = `/closet/${garment.id}`;
  const cost = costPerUse(garment);
  const { photos } = garment;
  const many = photos.length > 1;
  // Foto que se ve al deslizar (en el celular); las bolitas la marcan.
  const [index, setIndex] = useState(0);
  const active = Math.min(index, photos.length - 1);
  // En la compu, al pasar el mouse sobre la primera se ve la segunda (como en la tienda): las bolitas lo reflejan.
  const hoverSwap = many && active === 0;
  const unused = isUnused(garment, today);
  const sizes = wide ? "(min-width: 640px) 30vw, 100vw" : "(min-width: 1280px) 22vw, (min-width: 640px) 30vw, 48vw";
  const srcOf = (photo: (typeof photos)[number]) => (wide ? photo.url : photo.thumbUrl);
  // La calificación del estilista, si su análisis corresponde a la prenda como está ahora (como en la tarjeta del outfit).
  const review = useMemo(() => currentGarmentReview(garment), [garment]);

  function onScroll(event: UIEvent<HTMLElement>) {
    const { scrollLeft, clientWidth } = event.currentTarget;
    if (clientWidth > 0) setIndex(Math.round(scrollLeft / clientWidth));
  }

  return (
    <article className="flex flex-col gap-2">
      <div className="group relative aspect-3/4 overflow-hidden bg-surface">
        {/* Con varias fotos, el link es un carrusel: en el celular se desliza con el dedo de una foto a otra. */}
        <Link
          href={href}
          aria-label={many ? `${garment.name} (${photos.length} fotos)` : garment.name}
          onScroll={many ? onScroll : undefined}
          className={cn("absolute inset-0 flex", many && "no-scrollbar snap-x snap-mandatory overflow-x-auto overscroll-x-contain")}
        >
          {photos.map((photo, position) => (
            <div key={`${position}-${photo.id}`} className="relative h-full w-full shrink-0 snap-start snap-always">
              <GarmentPhoto
                src={srcOf(photo)}
                alt=""
                width={photo.width}
                height={photo.height}
                sizes={sizes}
                className={cn(!many && "transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none")}
              />
              {/* Al pasar el mouse se ve la segunda foto (p. ej. la espalda). En el celular no aplica: ahí se desliza. */}
              {many && position === 0 && (
                <GarmentPhoto
                  src={srcOf(photos[1])}
                  alt=""
                  width={photos[1].width}
                  height={photos[1].height}
                  sizes={sizes}
                  className="bg-surface opacity-0 transition-opacity duration-300 group-hover:opacity-100 motion-reduce:transition-none"
                />
              )}
            </div>
          ))}
        </Link>

        <div className="pointer-events-none absolute left-2 top-2 flex flex-col items-start gap-1">
          {isTopWorn && (
            <span className="bg-accent px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-paper">#1 Más usada</span>
          )}
          {isNewGarment(garment, today) && (
            <span className="bg-ink px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-paper">Nueva</span>
          )}
          {garment.archived && (
            <span className="bg-paper px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">
              {garment.retired ? `Depurada · ${RETIRE_DESTINATION_INFO[garment.retired.destination].done}` : "Archivada"}
            </span>
          )}
          {inLaundry(garment) && (
            <span className="flex items-center gap-1 bg-laundry px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-paper">
              <WashingMachine aria-hidden className="size-3" /> En la lavandería
            </span>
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

        {/* Una bolita gris por foto (solo si hay más de una); la alargada es la que se ve. */}
        {many && (
          <div aria-hidden className={cn("pointer-events-none absolute right-2 flex items-center gap-1", unused ? "bottom-8" : "bottom-2")}>
            {photos.map((photo, position) => (
              <span
                key={`${position}-${photo.id}`}
                className={cn(
                  // Un solo gris; el borde blanco fino es para que se vea también sobre fotos grises u oscuras.
                  "h-2 rounded-full bg-neutral-500 ring-1 ring-white/80 transition-[width] duration-200 motion-reduce:transition-none",
                  position === active ? "w-4" : "w-2",
                  hoverSwap && position === 0 && "group-hover:w-2",
                  hoverSwap && position === 1 && "group-hover:w-4",
                )}
              />
            ))}
          </div>
        )}

        {unused && (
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
