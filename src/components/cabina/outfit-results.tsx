"use client";

import {
  Bookmark,
  CalendarCheck,
  Check,
  ExternalLink,
  Lightbulb,
  Lock,
  LockOpen,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { GarmentPhoto } from "@/components/closet/garment-photo";
import { OutfitAnalysis } from "@/components/outfit/outfit-analysis";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { gradeTextClass } from "@/components/ui/grade-badge";
import { analyzeOutfit, formatGrade, outfitGrade } from "@/lib/cabina/analysis";
import { useToday } from "@/lib/client/use-today";
import { useProfile } from "@/lib/data/profile-context";
import { formatApproxMXN } from "@/lib/format";
import type { OutfitsResponse } from "@/lib/schemas/api";
import { FORMALITY_LABELS, OCCASION_LABELS, SEASON_LABELS, type Formality, type Occasion, type Season } from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import {
  OUTFIT_SLOT_LABELS,
  outfitPieces,
  outfitSignature,
  reviewMatches,
  type OutfitReview,
  type OutfitSlot,
  type SuggestedOutfit,
} from "@/lib/schemas/outfit";
import { goalFromMissingPieces } from "@/lib/schemas/shopping";
import { buildSheinSearchUrl } from "@/lib/shein";

export type CabinaRequest = { formality: Formality; season: Season | null; occasion: Occasion | null };

type Props = {
  response: OutfitsResponse;
  /** Cambia con cada generación: reinicia la animación de las prendas. */
  generation: number;
  request: CabinaRequest;
  active: number;
  onActive: (index: number) => void;
  byId: ReadonlyMap<string, Garment>;
  locked: ReadonlyArray<string>;
  onToggleLock: (garment: Garment) => void;
  /** Firma del outfit → id del outfit guardado. */
  saved: Readonly<Record<string, string>>;
  /** Firmas de los outfits marcados como usados hoy. */
  worn: ReadonlySet<string>;
  /** Firma del outfit → análisis del estilista. */
  reviews: Readonly<Record<string, OutfitReview>>;
  onReview: (outfit: SuggestedOutfit, review: OutfitReview) => void;
  /** Firma del outfit con una acción en curso. */
  busy: string | null;
  onSave: (outfit: SuggestedOutfit) => void;
  onToggleWorn: (outfit: SuggestedOutfit) => void;
  onTray: (outfit: SuggestedOutfit) => void;
  /** Abre la cabina de prueba con este outfit. */
  onTryOn: (outfit: SuggestedOutfit) => void;
  onRegenerate: () => void;
  loading: boolean;
  /** Foto de cuerpo completo con la que se probaría (la de la formalidad o la más parecida); null si no hay. */
  tryOnPhoto: { formality: Formality; exact: boolean } | null;
};

function OutfitPiece({
  garment,
  slot,
  index,
  locked,
  onToggleLock,
}: {
  garment: Garment | undefined;
  slot: OutfitSlot | "accessory";
  index: number;
  locked: boolean;
  onToggleLock: () => void;
}) {
  const delay = { animationDelay: `${index * 150}ms` };
  if (!garment) {
    return (
      <li className="flex flex-col gap-1.5">
        <div className="flex aspect-3/4 items-center justify-center bg-surface p-2 text-center text-xs text-muted">Prenda eliminada</div>
      </li>
    );
  }
  const cover = garment.photos[0];
  return (
    <li className="materialize flex flex-col gap-1.5" style={delay}>
      <div className="materialize-frame relative aspect-3/4 overflow-hidden bg-surface" style={delay}>
        <Link href={`/closet/${garment.id}`} aria-label={garment.name} className="absolute inset-0">
          <GarmentPhoto src={cover.thumbUrl} alt="" width={cover.width} height={cover.height} sizes="(min-width: 1024px) 12vw, 30vw" />
        </Link>
        <button
          type="button"
          onClick={onToggleLock}
          aria-pressed={locked}
          aria-label={locked ? `Quitar el candado a ${garment.name}` : `Poner candado a ${garment.name}`}
          title={locked ? "Con candado: se queda en la siguiente opción" : "Poner candado"}
          className={cn(
            "absolute right-1.5 top-1.5 flex size-8 items-center justify-center rounded-full shadow-sm transition-colors",
            locked ? "bg-ink text-paper" : "bg-paper/90 text-ink hover:bg-paper",
          )}
        >
          {locked ? <Lock className="size-4" /> : <LockOpen className="size-4" />}
        </button>
      </div>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">{OUTFIT_SLOT_LABELS[slot]}</p>
      <p className="line-clamp-2 text-xs leading-snug">{garment.name}</p>
    </li>
  );
}

/** Resultado de La Cabina: pestañas de opciones, prendas con candado, explicación y acciones. */
export function OutfitResults({
  response,
  generation,
  request,
  active,
  onActive,
  byId,
  locked,
  onToggleLock,
  saved,
  worn,
  reviews,
  onReview,
  busy,
  onSave,
  onToggleWorn,
  onTray,
  onTryOn,
  onRegenerate,
  loading,
  tryOnPhoto,
}: Props) {
  const today = useToday();
  const profileState = useProfile();
  const profile = profileState.status === "ready" ? profileState.profile : null;
  // Calificación de cada opción: la del estilista si ya la analizó; si no, la de las reglas (sin IA, sin la rotación).
  const grades = useMemo(
    () =>
      response.outfits.map((option) => {
        const review = reviews[outfitSignature(option.items)];
        if (review && reviewMatches(review, option.items, request.formality, request.season, request.occasion)) {
          return { value: review.grade, ok: review.rulesOk, byStylist: true };
        }
        const check = analyzeOutfit(option.items, byId, {
          formality: request.formality,
          season: request.season,
          occasion: request.occasion,
          today,
          profile: profile ?? {},
          // Igual que al armarlas: si había calzado que va, una opción sin calzado rompe una regla dura.
          requireShoes: response.requireShoes,
        });
        return { value: outfitGrade(check), ok: check.ok, byStylist: false };
      }),
    [response.outfits, response.requireShoes, reviews, byId, request.formality, request.season, request.occasion, today, profile],
  );
  const index = Math.min(active, response.outfits.length - 1);
  const outfit = response.outfits[index];
  const signature = outfitSignature(outfit.items);
  const savedId = saved[signature];
  const isSaved = Boolean(savedId);
  const isWorn = worn.has(signature);
  const isBusy = busy === signature;
  const lockedGarments = locked.map((id) => byId.get(id)).filter((garment): garment is Garment => garment != null);
  const summary = [
    FORMALITY_LABELS[request.formality],
    request.season && SEASON_LABELS[request.season],
    request.occasion && OCCASION_LABELS[request.occasion],
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <section aria-label="Outfits de la cabina" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">La cabina te propone</p>
          <p className="mt-1 text-sm text-muted">{summary}</p>
        </div>
        <div role="tablist" aria-label="Opciones" className="flex flex-wrap gap-2">
          {response.outfits.map((item, position) => (
            <button
              key={`${generation}-${position}`}
              type="button"
              role="tab"
              id={`opcion-${generation}-${position}`}
              aria-selected={position === index}
              aria-controls={`panel-${generation}`}
              onClick={() => onActive(position)}
              className={cn(
                "border px-3.5 py-2 text-xs font-bold uppercase tracking-wide transition-colors",
                position === index ? "border-ink bg-ink text-paper" : "border-line hover:border-ink",
              )}
            >
              Opción {position + 1}
              <span
                className={cn(
                  "ml-2 inline-flex items-center gap-0.5 font-mono font-semibold",
                  gradeTextClass(grades[position].value, { ok: grades[position].ok, surface: position === index ? "dark" : "light" }),
                )}
              >
                <span className="sr-only">, calificación {grades[position].byStylist ? "del estilista" : "de las reglas"} </span>
                {grades[position].byStylist && <Sparkles aria-hidden className="size-3" />}
                {formatGrade(grades[position].value)}
              </span>
            </button>
          ))}
        </div>
      </div>

      <article
        role="tabpanel"
        id={`panel-${generation}`}
        aria-labelledby={`opcion-${generation}-${index}`}
        className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-10"
      >
        <div className="min-w-0">
          <h2 className="font-display text-2xl font-extrabold uppercase tracking-wide">{outfit.title}</h2>
          <ul key={`${generation}-${index}`} className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4">
            {outfitPieces(outfit.items).map((piece, position) => {
              const garment = byId.get(piece.id);
              return (
                <OutfitPiece
                  key={piece.id}
                  garment={garment}
                  slot={piece.slot}
                  index={position}
                  locked={locked.includes(piece.id)}
                  onToggleLock={() => garment && onToggleLock(garment)}
                />
              );
            })}
          </ul>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <p className="text-sm leading-relaxed text-ink/85">{outfit.explanation}</p>
          {outfit.tips.length > 0 && (
            <ul className="flex flex-col gap-2 text-sm">
              {outfit.tips.map((tip) => (
                <li key={tip} className="flex gap-2">
                  <Lightbulb aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" />
                  {tip}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => onSave(outfit)} disabled={isSaved || isBusy}>
              {isSaved ? <Check className="size-3.5" /> : <Bookmark className="size-3.5" />}
              {isSaved ? "Guardado" : "Guardar outfit"}
            </Button>
            <Button size="sm" variant="secondary" aria-pressed={isWorn} onClick={() => onToggleWorn(outfit)} disabled={isBusy}>
              {isWorn ? <Check className="size-3.5" /> : <CalendarCheck className="size-3.5" />}
              {isWorn ? "Usado hoy" : "Lo usé hoy"}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => onTray(outfit)}>
              <ShoppingBag className="size-3.5" /> A la charola
            </Button>
            <Button size="sm" variant="accent" onClick={() => onTryOn(outfit)} disabled={!tryOnPhoto || !isSaved}>
              <Sparkles className="size-3.5" /> Probármelo
            </Button>
          </div>
          {savedId && (
            <Link href={`/outfits/${savedId}`} className="text-xs font-semibold underline">
              Ver el outfit guardado
            </Link>
          )}
          <p className="text-xs text-muted">
            {!tryOnPhoto ? (
              <>
                Para probártelo con IA,{" "}
                <Link href="/perfil#foto" className="font-semibold text-ink underline">
                  sube tus fotos de cuerpo completo
                </Link>{" "}
                en tu perfil.
              </>
            ) : !isSaved ? (
              "Guarda el outfit para probártelo: así la imagen que genere la IA queda guardada con él."
            ) : tryOnPhoto.exact ? (
              `“Probármelo” usa tu foto ${FORMALITY_LABELS[tryOnPhoto.formality]} y te dice el costo antes de generar.`
            ) : (
              <>
                No tienes foto {FORMALITY_LABELS[request.formality]}: se usará tu foto {FORMALITY_LABELS[tryOnPhoto.formality]}.{" "}
                <Link href="/perfil#foto" className="font-semibold text-ink underline">
                  Súbela en tu perfil
                </Link>
                .
              </>
            )}
          </p>
          <OutfitAnalysis
            items={outfit.items}
            formality={request.formality}
            season={request.season}
            occasion={request.occasion}
            requireShoes={response.requireShoes}
            review={reviews[signature] ?? null}
            onReview={(review) => onReview(outfit, review)}
            actionLabel="Analizar esta opción"
          />
        </div>
      </article>

      {/* En celular los candados van arriba y "Otra opción" a todo el ancho abajo. */}
      <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm">
          {lockedGarments.length > 0 ? (
            <>
              <span className="flex items-center gap-1.5 font-semibold">
                <Lock className="size-4" /> Con candado:
              </span>
              {lockedGarments.map((garment) => (
                <button
                  key={garment.id}
                  type="button"
                  onClick={() => onToggleLock(garment)}
                  aria-label={`Quitar el candado a ${garment.name}`}
                  className="flex items-center gap-1.5 border border-line px-2.5 py-1 text-xs hover:border-ink"
                >
                  {garment.name}
                  <X className="size-3" />
                </button>
              ))}
            </>
          ) : (
            <span className="text-muted">Pon candado a las prendas que quieras conservar y pide otra opción.</span>
          )}
        </div>
        <Button onClick={onRegenerate} disabled={loading} className="max-sm:w-full">
          <RefreshCw className={cn("size-4", loading && "animate-spin motion-reduce:animate-none")} />
          {loading ? "Buscando…" : "Otra opción"}
        </Button>
      </div>

      {response.missingPieces.length > 0 && (
        <aside className="border border-dashed border-line p-4">
          <p className="text-sm font-semibold">A tu clóset le falta para esto:</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {response.missingPieces.map((piece) => (
              <li key={piece.description}>
                <a
                  href={buildSheinSearchUrl(piece.description, profile?.clothingLine)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 bg-surface px-2.5 py-1 text-xs hover:bg-line"
                >
                  {piece.description}
                  <ExternalLink aria-hidden className="size-3" />
                  <span className="sr-only">(buscar en SHEIN, se abre en otra pestaña)</span>
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">
            Toca una para buscarla en SHEIN, o{" "}
            <Link
              href={`/shein?buscar=${encodeURIComponent(goalFromMissingPieces(response.missingPieces.map((piece) => piece.description)))}`}
              className="font-semibold text-ink underline underline-offset-2"
            >
              arma una lista con tu talla y precios
            </Link>
            .
          </p>
        </aside>
      )}

      {response.note && <p className="text-sm text-muted">{response.note}</p>}
      {response.estimatedUSD != null && (
        <p className="text-xs text-muted">
          Armado con IA ({response.model}) usando las fichas de tus prendas · esta generación costó {formatApproxMXN(response.estimatedUSD)}.
        </p>
      )}
    </section>
  );
}
