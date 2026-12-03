"use client";

import { CalendarDays, Check, Lightbulb, RefreshCw, Sparkles, type LucideIcon } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { GradeBadge } from "@/components/ui/grade-badge";
import { formatGrade, gradeColor, gradeVerdict, outfitGrade } from "@/lib/cabina/analysis";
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
  SEASON_LABELS,
  SEASONS,
  type Formality,
  type Occasion,
  type Season,
} from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import { outfitSignature, pruneOutfit, reviewMatches, type OutfitItems, type OutfitReview } from "@/lib/schemas/outfit";
import { BrokenRules, RulesBreakdown, useRulesCheck } from "./rules-check";

const NO_GARMENTS: Garment[] = [];
const NO_GARMENTS_BY_ID: ReadonlyMap<string, Garment> = new Map();

type Props = {
  items: OutfitItems;
  /** Para qué formalidad se analiza; null = la que sugieren sus prendas. */
  formality: Formality | null;
  season: Season | null;
  occasion?: Occasion | null;
  /** Si se pasan, se puede elegir para qué se analiza (charola). */
  onFormalityChange?: (formality: Formality) => void;
  onSeasonChange?: (season: Season | null) => void;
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
  onFormalityChange,
  onSeasonChange,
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
  const { target, check } = useRulesCheck(analyzable, byId, formality, season, today);
  const [run, setRun] = useState<Run>({ status: "idle" });
  const loading = run.status === "loading";

  // El análisis de esta sesión o el guardado: el que corresponda a lo que se ve ahora; si ninguno, el más reciente.
  const candidates = [run.status === "done" ? run.review : null, review].filter((item): item is OutfitReview => item != null);
  const current = candidates.find((item) => reviewMatches(item, analyzable, target, season)) ?? null;
  const shown = current ?? candidates[0] ?? null;
  const staleReason = shown && !current ? (shown.signature !== outfitSignature(analyzable) ? "prendas" : "ocasion") : null;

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

  const pickers = (onFormalityChange || onSeasonChange) && (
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
      {!formality && onFormalityChange && (
        <p className="text-xs text-muted">Por sus prendas va como {FORMALITY_LABELS[target].toLowerCase()}; cámbialo si es para otra ocasión.</p>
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
      <div
        className="score-screen flex items-center justify-between gap-4 px-4 py-3.5 font-mono"
        data-tone={gradeColor(shown.grade, shown.rulesOk)}
      >
        {loading ? (
          <span aria-hidden className="crt-sweep" />
        ) : (
          <span key={`${shown.signature}-${shown.grade}`} aria-hidden className="score-sweep" />
        )}
        <div className="relative min-w-0">
          <p className="text-[10px] uppercase tracking-[0.3em] opacity-75">Estilista de La Cabina</p>
          <p role={loading ? "status" : undefined} className="mt-1 text-sm font-bold uppercase tracking-wide">
            {loading ? "Analizando de nuevo…" : shown.verdict || gradeVerdict({ ok: shown.rulesOk, styleScore: shown.grade / 10 }).label}
          </p>
          <p className="mt-0.5 text-[11px] uppercase opacity-75">
            Para {FORMALITY_LABELS[shown.formality]}
            {shown.season ? ` · ${SEASON_LABELS[shown.season]}` : ""} · Reglas {formatGrade(shown.rulesGrade)}
          </p>
        </div>
        <p className="relative shrink-0 text-right">
          <span className="sr-only">Calificación del estilista: {formatGrade(shown.grade)} de 10</span>
          <span aria-hidden className="text-4xl font-bold leading-none tabular-nums">
            {formatGrade(shown.grade)}
          </span>
          <span aria-hidden className="text-sm opacity-75">
            /10
          </span>
        </p>
      </div>

      <div className="flex flex-col gap-4 p-4">
        {pickers}
        {staleReason && (
          <div className="flex flex-col gap-2 border border-brass/70 bg-cream/40 p-3 text-sm sm:flex-row sm:items-center">
            <p className="flex-1">
              {staleReason === "prendas"
                ? "Este análisis es de una versión anterior del outfit: cambiaron sus prendas."
                : "Este análisis es para otra formalidad o temporada."}
            </p>
            <Button size="sm" variant="accent" onClick={() => void analyze()} disabled={loading || !check}>
              {loading ? "Analizando…" : "Volver a analizar"}
            </Button>
          </div>
        )}
        {error}

        {shown.description && <p className="text-sm leading-relaxed text-ink/85">{shown.description}</p>}
        <ReviewList title="Por qué se ve bien" items={shown.whyItWorks} icon={Check} />
        {shown.features.length > 0 && (
          <div>
            <SectionTitle>Características</SectionTitle>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {shown.features.map((feature) => (
                <li key={feature} className="bg-surface px-2 py-1 text-xs">
                  {feature}
                </li>
              ))}
            </ul>
          </div>
        )}
        {shown.occasions.length > 0 && (
          <div>
            <SectionTitle>Funciona para</SectionTitle>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {shown.occasions.map((value) => (
                <li key={value} className="border border-ink px-2 py-0.5 text-xs font-semibold">
                  {OCCASION_LABELS[value]}
                </li>
              ))}
            </ul>
          </div>
        )}
        <ReviewList title="Casos de uso" items={shown.useCases} icon={CalendarDays} />
        <ReviewList title="Para mejorarlo" items={shown.improvements} icon={Lightbulb} accent />
        {!shown.rulesOk && <BrokenRules rules={shown.broken} />}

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

function SectionTitle({ children }: { children: ReactNode }) {
  return <p className="text-xs font-semibold uppercase tracking-wide">{children}</p>;
}

function ReviewList({ title, items, icon: Icon, accent }: { title: string; items: ReadonlyArray<string>; icon: LucideIcon; accent?: boolean }) {
  if (!items.length) return null;
  return (
    <div>
      <SectionTitle>{title}</SectionTitle>
      <ul className="mt-1.5 flex flex-col gap-1.5 text-sm">
        {items.map((item) => (
          <li key={item} className="flex gap-2">
            <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", accent ? "text-accent" : "text-muted")} />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}
