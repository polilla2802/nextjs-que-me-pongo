"use client";

import Image from "next/image";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { PHOTO_VIEW_LABELS, PHOTO_VIEWS, type PhotoView } from "@/lib/schemas/garment";
import { GarmentPhoto } from "./garment-photo";

export type GalleryPhoto = {
  key: string;
  src: string;
  thumbSrc: string;
  width?: number;
  height?: number;
  /** Vista de la foto ("Espalda", "Detalle"…). */
  label?: string;
};

type Props = {
  photos: ReadonlyArray<GalleryPhoto>;
  index: number;
  onIndexChange: (index: number) => void;
  alt: string;
  /** Miniaturas en columna a la izquierda en escritorio, como en la tienda. */
  thumbsSide?: boolean;
  /** Casilla extra al final de las miniaturas (p. ej. "+ foto"). */
  addTile?: ReactNode;
  /** Contenido encima de la foto (insignias, escaneo). */
  overlay?: ReactNode;
  eager?: boolean;
};

/**
 * Galería de fotos de una prenda: carrusel deslizable (celular) con miniaturas.
 * La primera foto es la principal.
 */
export function PhotoGallery({ photos, index, onIndexChange, alt, thumbsSide, addTile, overlay, eager }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  /** Índice al que llegó el usuario deslizando: ese cambio no debe volver a mover el carrusel. */
  const fromScroll = useRef<number | null>(null);
  const current = Math.max(0, Math.min(index, photos.length - 1));

  // Al tocar una miniatura (o cambiar la galería), el carrusel salta a la foto elegida.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    if (fromScroll.current === current) {
      fromScroll.current = null;
      return;
    }
    element.scrollTo({ left: current * element.clientWidth });
  }, [current, photos.length]);

  function onScroll() {
    const element = scroller.current;
    if (!element?.clientWidth) return;
    const next = Math.round(element.scrollLeft / element.clientWidth);
    if (next !== current && next >= 0 && next < photos.length) {
      fromScroll.current = next;
      onIndexChange(next);
    }
  }

  const photo = photos[current];
  const showThumbs = photos.length > 1 || Boolean(addTile);

  return (
    <div className={cn("flex min-w-0 flex-col gap-3", thumbsSide && "md:flex-row-reverse")}>
      <div className="relative min-w-0 flex-1">
        <div
          ref={scroller}
          onScroll={onScroll}
          aria-label={`Fotos de ${alt}`}
          className="no-scrollbar flex aspect-3/4 snap-x snap-mandatory overflow-x-auto overscroll-x-contain bg-surface"
        >
          {photos.map((item, position) => (
            <div key={item.key} className="relative h-full w-full shrink-0 snap-center">
              <GarmentPhoto
                src={item.src}
                alt={item.label ? `${alt} (${item.label.toLowerCase()})` : alt}
                width={item.width}
                height={item.height}
                sizes="(min-width: 768px) 45vw, 100vw"
                contain
                eager={eager && position === 0}
              />
            </div>
          ))}
        </div>
        {overlay}
        {photo?.label && photos.length > 1 && (
          <span className="pointer-events-none absolute bottom-3 left-3 bg-paper/90 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide">
            {current === 0 ? `${photo.label} · principal` : photo.label}
          </span>
        )}
        {photos.length > 1 && (
          <span className="pointer-events-none absolute bottom-3 right-3 rounded-full bg-ink/70 px-2 py-0.5 text-xs font-semibold tabular-nums text-paper">
            {current + 1}/{photos.length}
          </span>
        )}
      </div>

      {showThumbs && (
        <ol
          aria-label="Miniaturas"
          className={cn("no-scrollbar flex shrink-0 gap-2 overflow-x-auto", thumbsSide && "md:w-18 md:flex-col md:overflow-y-auto md:overflow-x-hidden")}
        >
          {photos.map((item, position) => (
            <li key={item.key} className="shrink-0">
              <button
                type="button"
                onClick={() => onIndexChange(position)}
                aria-label={`Ver foto ${position + 1}${item.label ? `: ${item.label}` : ""}${position === 0 ? " (principal)" : ""}`}
                aria-current={position === current ? "true" : undefined}
                className={cn(
                  "relative block h-20 w-15 overflow-hidden border-2 bg-surface md:h-24 md:w-18",
                  position === current ? "border-ink" : "border-transparent hover:border-line",
                )}
              >
                <Image src={item.thumbSrc} alt="" fill unoptimized sizes="72px" className="object-cover" />
              </button>
            </li>
          ))}
          {addTile && <li className="shrink-0">{addTile}</li>}
        </ol>
      )}
    </div>
  );
}

type ToolsProps = {
  view: PhotoView;
  onViewChange: (view: PhotoView) => void;
  isMain: boolean;
  onMakeMain: () => void;
  canRemove: boolean;
  onRemove: () => void;
  disabled?: boolean;
};

/** Controles de la foto que se está viendo: su vista, hacerla principal o quitarla. */
export function PhotoTools({ view, onViewChange, isMain, onMakeMain, canRemove, onRemove, disabled }: ToolsProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="flex items-center gap-2">
          <label htmlFor={id} className="text-muted">
            Vista
          </label>
          <select
            id={id}
            value={view}
            disabled={disabled}
            onChange={(event) => onViewChange(event.target.value as PhotoView)}
            className="h-9 border border-line bg-paper px-2 text-sm focus:border-ink focus:outline-none disabled:opacity-40"
          >
            {PHOTO_VIEWS.map((option) => (
              <option key={option} value={option}>
                {PHOTO_VIEW_LABELS[option]}
              </option>
            ))}
          </select>
        </span>
        {isMain ? (
          <span className="text-xs font-bold uppercase tracking-wide text-accent">Foto principal</span>
        ) : (
          <button type="button" disabled={disabled} onClick={onMakeMain} className="font-semibold hover:underline disabled:opacity-40">
            Hacer principal
          </button>
        )}
        {canRemove && (
          <button type="button" disabled={disabled} onClick={onRemove} className="text-danger hover:underline disabled:opacity-40">
            Quitar foto
          </button>
        )}
      </div>
      <p className="text-xs text-muted">La IA y el probador usan solo la foto principal; las demás son para que veas la prenda.</p>
    </div>
  );
}

/** Casilla "+ foto" para las miniaturas: abre la cámara o la galería del celular. */
export function AddPhotoTile({ onFiles, disabled, label = "Agregar fotos" }: { onFiles: (files: File[]) => void; disabled?: boolean; label?: string }) {
  return (
    <label
      className={cn(
        "flex h-20 w-15 cursor-pointer flex-col items-center justify-center gap-1 border border-dashed border-ink/40 text-center text-[10px] font-semibold uppercase leading-tight text-muted hover:border-ink hover:text-ink md:h-24 md:w-18",
        "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink",
        disabled && "pointer-events-none opacity-40",
      )}
    >
      <span aria-hidden className="text-xl leading-none">+</span>
      Foto
      <input
        type="file"
        accept="image/*"
        multiple
        disabled={disabled}
        aria-label={label}
        className="sr-only"
        onChange={(event) => {
          onFiles(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />
    </label>
  );
}
