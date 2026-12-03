import { CalendarDays, Check, Lightbulb, ShieldAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { formatGrade, gradeColor, gradeVerdict } from "@/lib/cabina/analysis";
import { FORMALITY_LABELS, OCCASION_LABELS, SEASON_LABELS, type Occasion } from "@/lib/schemas/enums";
import type { OutfitReviewContent } from "@/lib/schemas/outfit";

/*
 * Cómo se ve el análisis del estilista: la pantalla con la calificación y sus textos. Sin estado ni efectos,
 * para mostrarlo igual en la app y en la página pública de un link compartido (de un outfit o de una prenda).
 */

type ScoreScreenProps = {
  grade: number;
  /** false si rompe una regla dura: la pantalla va en rojo. */
  ok?: boolean;
  verdict: string;
  /** La línea de abajo del veredicto (para qué se analizó y la calificación de las reglas). */
  detail: ReactNode;
  /** Mientras se vuelve a analizar. */
  loading?: boolean;
  /** Al cambiar, se repite el barrido de la pantalla (p. ej. con un análisis nuevo). */
  sweepKey?: string;
};

/** La pantalla tipo CRT del estilista con el veredicto y la calificación, del color de su tramo. */
export function ScoreScreen({ grade, ok = true, verdict, detail, loading = false, sweepKey }: ScoreScreenProps) {
  return (
    <div className="score-screen flex items-center justify-between gap-4 px-4 py-3.5 font-mono" data-tone={gradeColor(grade, ok)}>
      {loading ? <span aria-hidden className="crt-sweep" /> : <span key={sweepKey ?? String(grade)} aria-hidden className="score-sweep" />}
      <div className="relative min-w-0">
        <p className="text-[10px] uppercase tracking-[0.3em] opacity-75">Estilista de La Cabina</p>
        <p role={loading ? "status" : undefined} className="mt-1 text-sm font-bold uppercase tracking-wide">
          {loading ? "Analizando de nuevo…" : verdict}
        </p>
        <p className="mt-0.5 text-[11px] uppercase opacity-75">{detail}</p>
      </div>
      <p className="relative shrink-0 text-right">
        <span className="sr-only">Calificación del estilista: {formatGrade(grade)} de 10</span>
        <span aria-hidden className="text-4xl font-bold leading-none tabular-nums">
          {formatGrade(grade)}
        </span>
        <span aria-hidden className="text-sm opacity-75">
          /10
        </span>
      </p>
    </div>
  );
}

/** La pantalla del análisis de un outfit: para qué formalidad y temporada se analizó, y la calificación de las reglas. */
export function ReviewScreen({ review, loading, sweepKey }: { review: OutfitReviewContent; loading?: boolean; sweepKey?: string }) {
  return (
    <ScoreScreen
      grade={review.grade}
      ok={review.rulesOk}
      verdict={review.verdict || gradeVerdict({ ok: review.rulesOk, styleScore: review.grade / 10 }).label}
      detail={
        <>
          Para {FORMALITY_LABELS[review.formality]}
          {review.season ? ` · ${SEASON_LABELS[review.season]}` : ""} · Reglas {formatGrade(review.rulesGrade)}
        </>
      }
      loading={loading}
      sweepKey={sweepKey}
    />
  );
}

/** Los textos del análisis de un outfit: descripción, por qué se ve bien, características, ocasiones, casos de uso y cómo mejorarlo. */
export function ReviewDetails({ review }: { review: OutfitReviewContent }) {
  return (
    <>
      {review.description && <ReviewDescription text={review.description} />}
      <ReviewList title="Por qué se ve bien" items={review.whyItWorks} icon={Check} />
      <FeatureChips features={review.features} />
      <OccasionChips occasions={review.occasions} />
      <ReviewList title="Casos de uso" items={review.useCases} icon={CalendarDays} />
      <ReviewList title="Para mejorarlo" items={review.improvements} icon={Lightbulb} accent />
      {!review.rulesOk && <BrokenRules rules={review.broken} />}
    </>
  );
}

/** Aviso de las reglas duras que rompe el outfit. */
export function BrokenRules({ rules }: { rules: ReadonlyArray<string> }) {
  return (
    <div className="flex gap-2 border border-danger/40 bg-danger/5 p-3 text-sm">
      <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
      <div className="min-w-0">
        <p className="font-semibold">Rompe {rules.length === 1 ? "una regla" : `${rules.length} reglas`} de La Cabina:</p>
        <ul className="mt-1 list-disc pl-4">
          {rules.map((rule) => (
            <li key={rule}>{rule.charAt(0).toUpperCase() + rule.slice(1)}</li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-muted">La Cabina no te lo propondría así.</p>
      </div>
    </div>
  );
}

export function ReviewDescription({ text }: { text: string }) {
  return <p className="text-sm leading-relaxed text-ink/85">{text}</p>;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <p className="text-xs font-semibold uppercase tracking-wide">{children}</p>;
}

export function ReviewList({ title, items, icon: Icon, accent }: { title: string; items: ReadonlyArray<string>; icon: LucideIcon; accent?: boolean }) {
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

export function FeatureChips({ features }: { features: ReadonlyArray<string> }) {
  if (!features.length) return null;
  return (
    <div>
      <SectionTitle>Características</SectionTitle>
      <ul className="mt-1.5 flex flex-wrap gap-1.5">
        {features.map((feature) => (
          <li key={feature} className="bg-surface px-2 py-1 text-xs">
            {feature}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function OccasionChips({ occasions }: { occasions: ReadonlyArray<Occasion> }) {
  if (!occasions.length) return null;
  return (
    <div>
      <SectionTitle>Funciona para</SectionTitle>
      <ul className="mt-1.5 flex flex-wrap gap-1.5">
        {occasions.map((value) => (
          <li key={value} className="border border-ink px-2 py-0.5 text-xs font-semibold">
            {OCCASION_LABELS[value]}
          </li>
        ))}
      </ul>
    </div>
  );
}
