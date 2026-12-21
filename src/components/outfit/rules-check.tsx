"use client";

import { Lightbulb, RotateCcw } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { swatchBackground } from "@/components/ui/color-swatches";
import {
  analyzeOutfit,
  canAnalyze,
  describeColors,
  describeCondition,
  describeInterest,
  describeOccasionFit,
  describeProportion,
  formatGrade,
  gradeColor,
  gradeVerdict,
  inferFormality,
  joinList,
  outfitGrade,
  outfitTips,
} from "@/lib/cabina/analysis";
import { SCORE_ADJUSTMENTS, type RuleCheck, type ScorePartKey } from "@/lib/cabina/outfit-rules";
import { useProfile } from "@/lib/data/profile-context";
import {
  COLOR_FAMILY_INFO,
  FORMALITIES,
  FORMALITY_LABELS,
  OCCASION_LABELS,
  SEASON_LABELS,
  UNDERTONE_INFO,
  type Formality,
  type Occasion,
  type Season,
} from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import type { OutfitItems } from "@/lib/schemas/outfit";
import type { ProfileDraft } from "@/lib/schemas/profile";
import { BrokenRules } from "./review-panel";

const NO_PROFILE: ProfileDraft = {};

/** "4.5", "+0.5", "−1.5" (puntos sobre 10). */
function points(value: number, signed = false): string {
  const rounded = Math.round(value * 10) / 10;
  const text = Math.abs(rounded).toLocaleString("es-MX", { maximumFractionDigits: 1 });
  if (!signed) return text;
  return rounded > 0 ? `+${text}` : rounded < 0 ? `−${text}` : "0";
}

/** Qué tan cerca quedan sus prendas de la formalidad para la que se califica. */
function describeFormality(average: number, target: Formality): string {
  const wanted = FORMALITY_LABELS[target].toLowerCase();
  const diff = average - FORMALITIES.indexOf(target);
  if (diff === 0) return `Sus prendas van justo con ${wanted}.`;
  const direction = diff < 0 ? "formales" : "casuales";
  if (Math.abs(diff) < 1) return `Sus prendas quedan un poco más ${direction} que ${wanted}.`;
  const averageLabel = FORMALITY_LABELS[FORMALITIES[Math.round(average)]].toLowerCase();
  return `En promedio sus prendas son ${averageLabel}: más ${direction} que ${wanted}.`;
}

/** La calificación de las reglas de moda (sin IA) para estas prendas, formalidad, temporada y ocasión. */
export function useRulesCheck(
  items: OutfitItems,
  byId: ReadonlyMap<string, Garment>,
  formality: Formality | null,
  season: Season | null,
  today: string,
  occasion: Occasion | null = null,
): { target: Formality; check: RuleCheck | null } {
  const profileState = useProfile();
  const profile = profileState.status === "ready" ? profileState.profile : NO_PROFILE;
  const target = formality ?? inferFormality(items, byId);
  const ready = canAnalyze(items, byId);
  const check = useMemo(
    () => (ready ? analyzeOutfit(items, byId, { formality: target, season, occasion, today, profile }) : null),
    [ready, items, byId, target, season, occasion, today, profile],
  );
  return { target, check };
}

/** De dónde sale cada punto de las reglas, qué regla dura rompe y qué cambiar para subirle. */
export function RulesBreakdown({
  check,
  items,
  byId,
  target,
  hideBroken = false,
}: {
  check: RuleCheck;
  items: OutfitItems;
  byId: ReadonlyMap<string, Garment>;
  target: Formality;
  /** Si el aviso de reglas rotas ya se muestra en otro lado. */
  hideBroken?: boolean;
}) {
  const { breakdown } = check;
  const tips = outfitTips(check, items, byId, { formality: target });
  const names = (ids: ReadonlyArray<string>) => joinList(ids.map((id) => byId.get(id)?.name ?? "una prenda"));
  const part = (key: ScorePartKey) => `${points(breakdown.maxPoints[key] * (breakdown.parts[key] ?? 0))} / ${points(breakdown.maxPoints[key])}`;
  const occasionDetail = describeOccasionFit(breakdown, names);
  const proportionDetail = describeProportion(breakdown);

  return (
    <div className="flex flex-col gap-4">
      {!check.ok && !hideBroken && <BrokenRules rules={check.broken} />}

      <dl className="flex flex-col divide-y divide-line text-sm">
        <Factor
          label="Colores"
          value={part("colors")}
          detail={
            <>
              {breakdown.colors.accents.map((family) => (
                <span
                  key={family}
                  aria-hidden
                  title={COLOR_FAMILY_INFO[family].label}
                  className="mr-1 inline-block size-2.5 rounded-full border border-black/15 align-[-1px]"
                  style={{ background: swatchBackground(family) }}
                />
              ))}
              {describeColors(breakdown.colors)}
            </>
          }
        />
        <Factor label="Formalidad" value={part("formality")} detail={describeFormality(breakdown.averageFormality, target)} />
        {occasionDetail && (
          <Factor
            label={`Ocasión: ${OCCASION_LABELS[breakdown.occasion!]}`}
            value={part("occasion")}
            danger={breakdown.occasionIds.banned.length > 0}
            detail={occasionDetail}
          />
        )}
        <Factor label="Calzado" value={part("shoes")} detail={breakdown.hasShoes ? "Lleva calzado." : "Sin calzado: el outfit se ve incompleto."} />
        <Factor label="Punto de interés" value={part("interest")} detail={describeInterest(breakdown)} />
        <Factor label="Estado de la ropa" value={part("condition")} danger={breakdown.dressy && breakdown.wornOutIds.length > 0} detail={describeCondition(breakdown, names)} />
        {proportionDetail && <Factor label="Proporción" value={part("proportion")} detail={proportionDetail} />}
        {breakdown.favoriteIds.length > 0 && (
          <Factor
            label="Tus colores"
            value={points(10 * SCORE_ADJUSTMENTS.favorite * Math.min(2, breakdown.favoriteIds.length), true)}
            detail={`${names(breakdown.favoriteIds)}: en tus colores favoritos.`}
          />
        )}
        {breakdown.avoidedIds.length > 0 && (
          <Factor
            label="Colores que evitas"
            value={points(-10 * SCORE_ADJUSTMENTS.avoided * breakdown.avoidedIds.length, true)}
            danger
            detail={`${names(breakdown.avoidedIds)}.`}
          />
        )}
        {breakdown.dressy && breakdown.wornOutIds.length > 0 && (
          <Factor
            label="Gastada para la ocasión"
            value={points(-10 * SCORE_ADJUSTMENTS.wornOut * breakdown.wornOutIds.length, true)}
            danger
            detail={`${names(breakdown.wornOutIds)}: en algo arreglado una prenda vieja se nota mucho.`}
          />
        )}
        {breakdown.dressy && breakdown.flawedIds.length > 0 && (
          <Factor
            label="Con detalles para la ocasión"
            value={points(-10 * SCORE_ADJUSTMENTS.flawed * breakdown.flawedIds.length, true)}
            danger
            detail={`${names(breakdown.flawedIds)}: su estado (5 o 6 de 10) se nota en algo arreglado.`}
          />
        )}
        {breakdown.occasionIds.discouraged.length > 0 && (
          <Factor
            label="No luce para la ocasión"
            value={points(-10 * SCORE_ADJUSTMENTS.discouraged * breakdown.occasionIds.discouraged.length, true)}
            danger
            detail={`${names(breakdown.occasionIds.discouraged)}.`}
          />
        )}
        {breakdown.flatteringIds.length > 0 && breakdown.undertone && (
          <Factor
            label="Tu subtono"
            value={points(10 * SCORE_ADJUSTMENTS.undertone, true)}
            detail={`${names(breakdown.flatteringIds)}: un color que le va a tu subtono ${UNDERTONE_INFO[breakdown.undertone].label.toLowerCase()}, cerca de la cara.`}
          />
        )}
      </dl>

      {breakdown.recentIds.length > 0 && (
        <p className="flex gap-2 text-xs text-muted">
          <RotateCcw aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span>
            Usaste {names(breakdown.recentIds)} en los últimos 3 días. No le baja a la calificación; si dos outfits
            quedan casi iguales, La Cabina prefiere el que rota tu ropa.
          </span>
        </p>
      )}

      {tips.length > 0 && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide">Para subirle (según las reglas)</p>
          <ul className="mt-1.5 flex flex-col gap-1.5 text-sm">
            {tips.map((tip) => (
              <li key={tip} className="flex gap-2">
                <Lightbulb aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" />
                {tip}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * Revisión en vivo con las reglas de moda (sin IA, sin costo). Se usa al editar un outfit:
 * la calificación cambia con cada prenda que quitas o agregas.
 */
export function RulesCheck({
  items,
  byId,
  today,
  formality,
  season,
  occasion = null,
}: {
  items: OutfitItems;
  byId: ReadonlyMap<string, Garment>;
  today: string;
  formality: Formality | null;
  season: Season | null;
  occasion?: Occasion | null;
}) {
  const { target, check } = useRulesCheck(items, byId, formality, season, today, occasion);
  if (!check) {
    return <p className="border border-dashed border-line p-4 text-sm text-muted">Para calificarlo necesita una prenda de arriba y una de abajo, o una pieza.</p>;
  }
  const grade = outfitGrade(check);
  const verdict = gradeVerdict(check);
  return (
    <section aria-label="Revisión con las reglas de moda" className="flex flex-col border border-line">
      <div className="score-screen flex items-center justify-between gap-4 px-4 py-3.5 font-mono" data-tone={gradeColor(grade, check.ok)}>
        <span key={`${grade}-${verdict.tone}`} aria-hidden className="score-sweep" />
        <div className="relative min-w-0">
          <p className="text-[10px] uppercase tracking-[0.3em] opacity-75">Reglas de La Cabina · en vivo</p>
          <p className="mt-1 text-sm font-bold uppercase tracking-wide">{verdict.label}</p>
          <p className="mt-0.5 text-[11px] uppercase opacity-75">
            Para {FORMALITY_LABELS[target]}
            {season ? ` · ${SEASON_LABELS[season]}` : ""}
            {occasion ? ` · ${OCCASION_LABELS[occasion]}` : ""}
          </p>
        </div>
        <p className="relative shrink-0 text-right">
          <span className="sr-only">Calificación de las reglas: {formatGrade(grade)} de 10</span>
          <span aria-hidden className="text-4xl font-bold leading-none tabular-nums">
            {formatGrade(grade)}
          </span>
          <span aria-hidden className="text-sm opacity-75">
            /10
          </span>
        </p>
      </div>
      <div className="flex flex-col gap-4 p-4">
        {!formality && (
          <p className="-mt-1 text-xs text-muted">Por sus prendas se califica como {FORMALITY_LABELS[target].toLowerCase()}: no tiene una formalidad elegida.</p>
        )}
        <RulesBreakdown check={check} items={items} byId={byId} target={target} />
        <p className="text-[11px] text-muted">Sin IA y sin costo. Al guardar, el estilista puede volver a analizarlo a fondo.</p>
      </div>
    </section>
  );
}

/** Una fila del desglose: el concepto y su explicación a la izquierda, los puntos a la derecha. */
function Factor({ label, value, detail, danger }: { label: string; value: string; detail: ReactNode; danger?: boolean }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-2 first:pt-0 last:pb-0">
      <dt className="font-semibold">{label}</dt>
      <dd className={cn("row-span-2 font-mono text-sm font-bold tabular-nums", danger && "text-danger")}>{value}</dd>
      <dd className="text-xs text-muted">{detail}</dd>
    </div>
  );
}
