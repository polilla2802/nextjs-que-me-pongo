"use client";

import { Camera, ExternalLink, Loader2, Sparkles } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ChangeEvent } from "react";
import { buttonClasses } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { formatMXN } from "@/lib/format";
import { FORMALITY_LABELS, type ClothingLine } from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import {
  canTryOnSuggestion,
  formatPriceRange,
  SHOPPING_PRIORITY_LABELS,
  type ProductPhoto,
  type ShoppingPriority,
  type ShoppingSuggestion,
} from "@/lib/schemas/shopping";
import type { TryOnRecord } from "@/lib/schemas/tryon";
import { buildSheinSearchUrl } from "@/lib/shein";
import { CategoryIllustration } from "./category-illustration";

const PRIORITY_BADGE: Readonly<Record<ShoppingPriority, string>> = {
  alta: "bg-accent text-paper",
  media: "bg-ink text-paper",
  baja: "bg-paper text-muted",
};

/** Botón para elegir una foto (un <label> con el input escondido, para que funcione en el celular). */
const FILE_BUTTON =
  "flex min-h-9 cursor-pointer items-center justify-center gap-1.5 px-3 py-2 text-center text-xs font-semibold uppercase leading-tight tracking-wide transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink";

type Props = {
  suggestion: ShoppingSuggestion;
  photo: ProductPhoto | undefined;
  /** El try-on más reciente de este producto, si ya se lo probó. */
  tryOn: TryOnRecord | undefined;
  /** Prendas del clóset con las que combina (las que todavía existen). */
  pairs: Garment[];
  clothingLine: ClothingLine | null;
  busy: boolean;
  error: string | null;
  onPhoto: (file: File) => void;
  onTryOn: () => void;
};

/** Tarjeta de una prenda sugerida: ilustración (o la foto que subiste), talla, precio estimado y los botones. */
export function SheinCard({ suggestion, photo, tryOn, pairs, clothingLine, busy, error, onPhoto, onTryOn }: Props) {
  const price =
    suggestion.priceMinMXN != null && suggestion.priceMaxMXN != null
      ? formatPriceRange(suggestion.priceMinMXN, suggestion.priceMaxMXN, formatMXN)
      : null;
  const tryable = canTryOnSuggestion(suggestion);
  const details = [suggestion.size && `Talla ${suggestion.size}`, suggestion.colorName].filter(Boolean).join(" · ");

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Se limpia para poder elegir la misma foto otra vez.
    event.target.value = "";
    if (file) onPhoto(file);
  }

  return (
    <article className="flex flex-col gap-2">
      <div className="relative aspect-3/4 overflow-hidden bg-surface">
        {photo ? (
          <Image
            src={photo.thumbUrl}
            alt={`Foto del producto: ${suggestion.name}`}
            fill
            unoptimized
            sizes="(min-width: 1280px) 20vw, (min-width: 640px) 30vw, 48vw"
            className="object-cover"
          />
        ) : (
          <CategoryIllustration category={suggestion.category} colorFamily={suggestion.colorFamily} />
        )}

        <div className="pointer-events-none absolute left-2 top-2 flex flex-col items-start gap-1">
          <span className={cn("px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide", PRIORITY_BADGE[suggestion.priority])}>
            {SHOPPING_PRIORITY_LABELS[suggestion.priority]}
          </span>
          {photo && <span className="bg-success px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-paper">Ya lo encontraste</span>}
        </div>

        {tryOn && (
          <a
            href={tryOn.image.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Ver cómo te queda: ${suggestion.name}`}
            className="absolute bottom-2 right-2 flex items-center gap-1.5 bg-paper/95 py-1 pl-1 pr-2 text-[11px] font-semibold shadow-sm hover:bg-paper"
          >
            <span className="relative h-10 w-8 shrink-0 overflow-hidden bg-surface">
              <Image src={tryOn.image.thumbUrl} alt="" fill unoptimized sizes="32px" className="object-cover" />
            </span>
            Así te queda
          </a>
        )}

        {busy && (
          <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-paper/80 text-xs font-semibold">
            <Loader2 aria-hidden className="size-5 animate-spin motion-reduce:animate-none" /> Subiendo la foto…
          </div>
        )}
      </div>

      <div className="min-w-0">
        <p className="line-clamp-2 text-sm leading-snug">{suggestion.name}</p>
        {details && <p className="line-clamp-1 text-xs text-muted">{details}</p>}
        {price && (
          <p className="mt-0.5 text-sm font-bold text-accent">
            <span className="text-xs font-semibold">Estimado</span> {price}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <a
          href={buildSheinSearchUrl(suggestion.searchQuery || suggestion.name, clothingLine)}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClasses({ size: "sm" })}
        >
          Buscar en SHEIN <ExternalLink aria-hidden className="size-3.5" />
          <span className="sr-only">(se abre en otra pestaña)</span>
        </a>
        {tryable &&
          (photo ? (
            <div className="grid grid-cols-[1fr_auto] gap-1.5">
              <button type="button" onClick={onTryOn} disabled={busy} className={buttonClasses({ size: "sm", variant: "accent" })}>
                <Sparkles aria-hidden className="size-3.5" /> Probármelo
              </button>
              <label className={cn(FILE_BUTTON, "border border-line hover:border-ink", busy && "pointer-events-none opacity-40")} title="Cambiar la foto">
                <input type="file" accept="image/*" className="sr-only" onChange={pick} disabled={busy} />
                <Camera aria-hidden className="size-3.5" />
                <span className="sr-only">Cambiar la foto del producto</span>
              </label>
            </div>
          ) : (
            <label className={cn(FILE_BUTTON, "border border-ink hover:bg-surface", busy && "pointer-events-none opacity-40")}>
              <input type="file" accept="image/*" className="sr-only" onChange={pick} disabled={busy} />
              Ya lo encontré: subir foto y probar
            </label>
          ))}
        {error && (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        )}
      </div>

      <details className="text-xs">
        <summary className="cursor-pointer select-none font-semibold underline-offset-2 hover:underline">Por qué te va</summary>
        <div className="mt-2 flex flex-col gap-2 text-ink/85">
          {suggestion.why && <p>{suggestion.why}</p>}
          {suggestion.fit && (
            <p>
              <span className="font-semibold">Cómo te debe quedar:</span> {suggestion.fit}
            </p>
          )}
          <p className="text-muted">{FORMALITY_LABELS[suggestion.formality]}</p>
          {pairs.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="font-semibold">Combina con:</span>
              <div className="flex flex-wrap gap-1">
                {pairs.map((garment) => (
                  <Link
                    key={garment.id}
                    href={`/closet/${garment.id}`}
                    aria-label={garment.name}
                    title={garment.name}
                    className="relative h-12 w-9 overflow-hidden bg-surface"
                  >
                    <Image src={garment.photos[0].thumbUrl} alt="" fill unoptimized sizes="36px" className="object-cover" />
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      </details>
    </article>
  );
}
