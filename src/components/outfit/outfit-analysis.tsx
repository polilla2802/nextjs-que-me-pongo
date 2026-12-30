"use client";

import { RefreshCw, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { GradeBadge } from "@/components/ui/grade-badge";
import { gradeVerdict, outfitGrade } from "@/lib/cabina/analysis";
import { toAiProfile, toReviewCatalog } from "@/lib/cabina/catalog";
import { describeAiError, requestOutfitReview } from "@/lib/client/ai-fetch";
import { useToday } from "@/lib/client/use-today";
import { useGarments } from "@/lib/data/garments-context";
import { useProfile } from "@/lib/data/profile-context";
import { formatShortDate, localDateKey } from "@/lib/dates";
import { formatApproxMXN } from "@/lib/format";
import {
  FORMALITIES,
  FORMALITY_LABELS,
  OCCASION_LABELS,
  OCCASIONS,
  SEASON_LABELS,
  SEASONS,
  type Formality,
  type Occasion,
  type Season,
} from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import { pruneOutfit, reviewMismatch, type OutfitItems, type OutfitReview } from "@/lib/schemas/outfit";
import { ReviewDetails, ReviewScreen } from "./review-panel";
import { RulesBreakdown, useRulesCheck } from "./rules-check";

const NO_GARMENTS: Garment[] = [];
const NO_GARMENTS_BY_ID: ReadonlyMap<string, Garment> = new Map();

type Props = {
  items: OutfitItems;
  /** Para qué formalidad se analiza; null = la que sugieren sus prendas. */
  formality: Formality | null;
  season: Season | null;
  occasion?: Occasion | null;
  /** Solo en La Cabina: si había calzado que va, un outfit sin calzado rompe una regla dura. */
  requireShoes?: boolean;
  /** Si se pasan, se puede elegir para qué se analiza (charola). */
  onFormalityChange?: (formality: Formality) => void;
  onSeasonChange?: (season: Season | null) => void;
  onOccasionChange?: (occasion: Occasion | null) => void;
  /** Un análisis ya hecho (guardado con el outfit, o de antes de guardarlo). */
  review?: OutfitReview | null;
  /** Al terminar un análisis nuevo (para guardarlo con el outfit). */
  onReview?: (review: OutfitReview) => void;
  actionLabel?: string;
};

type Run = { status: "idle" } | { status: "loading" } | { status: "error"; message: string } | { status: "done"; review: OutfitReview };

function chipClasses(active: boolean): string {
  return cn(
    "border px-2.5 py-1 text-xs transition-colors",
    active ? "border-ink bg-ink font-semibold text-paper" : "border-line bg-paper hover:border-ink",
  );
}

/**
 * "Analizar mi outfit": el estilista de La Cabina (Claude, `CLAUDE_ANALYSIS_MODEL`) lo califica con las reglas
 * de moda y explica por qué se ve bien, sus características, para qué ocasiones y casos de uso funciona y cómo
 * mejorarlo. Cuesta centavos, así que solo se pide con el botón; el resultado se guarda con el outfit.
 */
export function OutfitAnalysis({
  items,
  formality,
  season,
  occasion = null,
  requireShoes = false,
  onFormalityChange,
  onSeasonChange,
  onOccasionChange,
  review = null,
  onReview,
  actionLabel = "Analizar mi outfit",
}: Props) {
  const garmentsState = useGarments();
  const profileState = useProfile();
  const today = useToday();
  const garments = garmentsState.status === "ready" ? garmentsState.garments : NO_GARMENTS;
  const byId = garmentsState.status === "ready" ? garmentsState.byId : NO_GARMENTS_BY_ID;
  // Las prendas borradas no se mandan ni cuentan para saber si el análisis sigue vigente.
  const analyzable = useMemo(() => pruneOutfit(items, (id) => byId.has(id)), [items, byId]);
  const { target, check } = useRulesCheck(analyzable, byId, formality, season, today, occasion, requireShoes);
  const [run, setRun] = useState<Run>({ status: "idle" });
  const loading = run.status === "loading";

  // El análisis de esta sesión o el guardado: el que corresponda a lo que se ve ahora; si ninguno, el más reciente.
  const candidates = [run.status === "done" ? run.review : null, review].filter((item): item is OutfitReview => item != null);
  const current = candidates.find((item) => reviewMismatch(item, analyzable, target, season, occasion) == null) ?? null;
  const shown = current ?? candidates[0] ?? null;
  const staleReason = shown && !current ? reviewMismatch(shown, analyzable, target, season, occasion) : null;

  async function analyze() {
    if (!check || loading) return;
    setRun({ status: "loading" });
    try {
      const profile = profileState.status === "ready" ? profileState.profile : {};
      const { review: data } = await requestOutfitReview({
        items: analyzable,
        formality: target,
        season,
        occasion,
        ...(requireShoes ? { requireShoes } : {}),
        today,
        profile: toAiProfile(profile, new Date()),
        catalog: toReviewCatalog(garments, analyzable),
      });
      const result: OutfitReview = { ...data, analyzedAt: new Date() };
      setRun({ status: "done", review: result });
      onReview?.(result);
    } catch (failure) {
      setRun({ status: "error", message: describeAiError(failure) });
    }
  }

  const pickers = (onFormalityChange || onSeasonChange || onOccasionChange) && (
    <div className="flex flex-col gap-2">
      {onFormalityChange && (
        <div role="radiogroup" aria-label="Analizarlo para" className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-semibold">Para:</span>
          {FORMALITIES.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={target === value}
              disabled={loading}
              onClick={() => onFormalityChange(value)}
              className={chipClasses(target === value)}
            >
              {FORMALITY_LABELS[value]}
            </button>
          ))}
        </div>
      )}
      {onSeasonChange && (
        <div role="radiogroup" aria-label="Temporada" className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-semibold">Temporada:</span>
          {[null, ...SEASONS].map((value) => (
            <button
              key={value ?? "todas"}
              type="button"
              role="radio"
              aria-checked={season === value}
              disabled={loading}
              onClick={() => onSeasonChange(value)}
              className={chipClasses(season === value)}
            >
              {value ? SEASON_LABELS[value] : "Cualquiera"}
            </button>
          ))}
        </div>
      )}
      {onOccasionChange && (
        <div role="radiogroup" aria-label="Ocasión" className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-semibold">Ocasión:</span>
          {[null, ...OCCASIONS].map((value) => (
            <button
              key={value ?? "ninguna"}
              type="button"
              role="radio"
              aria-checked={occasion === value}
              disabled={loading}
              onClick={() => onOccasionChange(value)}
              className={chipClasses(occasion === value)}
            >
              {value ? OCCASION_LABELS[value] : "Cualquiera"}
            </button>
          ))}
        </div>
      )}
      {!formality && onFormalityChange && (
        <p className="text-xs text-muted">
          Por sus prendas va como {FORMALITY_LABELS[target].toLowerCase()}; cámbialo si lo quieres para algo más formal o más casual.
        </p>
      )}
    </div>
  );

  const error = run.status === "error" && (
    <p role="alert" className="text-sm text-danger">
      {run.message}
    </p>
  );

  if (!shown) {
    return (
      <section aria-label="Análisis del outfit" className="flex flex-col gap-3 border border-line p-4">
        <div className="flex items-start gap-2.5">
          <Sparkles aria-hidden className="mt-0.5 size-5 shrink-0 text-accent" />
          <div className="min-w-0">
            <p className="font-semibold">El estilista de La Cabina</p>
            <p className="text-xs text-muted">
              Lo revisa con las reglas de moda y te dice su calificación, por qué se ve bien, sus características, para
              qué ocasiones funciona y cómo mejorarlo.
            </p>
          </div>
        </div>
        {pickers}
        {check && (
          <p className="text-xs">
            <span className="font-semibold">Reglas de La Cabina:</span> <GradeBadge grade={outfitGrade(check)} ok={check.ok} />
            /10 · {gradeVerdict(check).label}
            {!check.ok && <span className="text-danger"> ({check.broken.join(", ")})</span>}
          </p>
        )}
        {loading ? (
          <Scanning />
        ) : (
          <Button variant="accent" onClick={() => void analyze()} disabled={!check}>
            <Sparkles className="size-4" /> {actionLabel}
          </Button>
        )}
        {error}
        <p className="text-[11px] text-muted">
          {check ? "Usa IA (Claude) con las fichas de tus prendas, sin fotos: cuesta entre 15 y 35 centavos." : "Para analizarlo necesita una prenda de arriba y una de abajo, o una pieza."}
        </p>
      </section>
    );
  }

  return (
    <section aria-label="Análisis del outfit" className="flex flex-col border border-line">
      <ReviewScreen review={shown} loading={loading} sweepKey={`${shown.signature}-${shown.grade}`} />

      <div className="flex flex-col gap-4 p-4">
        {pickers}
        {staleReason && (
          <div className="flex flex-col gap-2 border border-brass/70 bg-cream/40 p-3 text-sm sm:flex-row sm:items-center">
            <p className="flex-1">
              {staleReason === "prendas"
                ? "Este análisis es de una versión anterior del outfit: cambiaron sus prendas."
                : staleReason === "reglas"
                  ? "Cambiamos las reglas con que se califica: este análisis es de antes. Vuelve a analizarlo para ver su calificación nueva."
                  : "Este análisis es para otra formalidad, temporada u ocasión."}
            </p>
            <Button size="sm" variant="accent" onClick={() => void analyze()} disabled={loading || !check}>
              {loading ? "Analizando…" : "Volver a analizar"}
            </Button>
          </div>
        )}
        {error}

        <ReviewDetails review={shown} />

        {check && (
          <details className="border-t border-line pt-3">
            <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide">Desglose de las reglas (sin IA)</summary>
            <div className="mt-3">
              <RulesBreakdown check={check} items={analyzable} byId={byId} target={target} hideBroken />
            </div>
          </details>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <p className="text-[11px] text-muted">
            {[
              `Analizado con ${shown.model}`,
              shown.analyzedAt ? `el ${formatShortDate(localDateKey(shown.analyzedAt))}` : null,
              shown.estimatedUSD != null ? `costó ${formatApproxMXN(shown.estimatedUSD)}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {!staleReason && (
            <Button size="sm" variant="secondary" onClick={() => void analyze()} disabled={loading || !check}>
              <RefreshCw className={cn("size-3.5", loading && "animate-spin motion-reduce:animate-none")} />
              {loading ? "Analizando…" : "Volver a analizar"}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

/** Pantalla verde mientras el estilista responde (10 a 30 s). */
function Scanning() {
  return (
    <div role="status" className="score-screen flex flex-col gap-1 px-4 py-3.5 font-mono">
      <span aria-hidden className="crt-sweep" />
      <p className="relative text-[10px] uppercase tracking-[0.3em] opacity-75">Estilista de La Cabina</p>
      <p className="relative text-sm font-bold uppercase tracking-wide">
        Analizando tu outfit
        <span aria-hidden className="crt-cursor">
          _
        </span>
      </p>
      <p className="relative text-[11px] uppercase opacity-75">Tarda de 10 a 30 segundos</p>
    </div>
  );
}
