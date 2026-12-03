"use client";

import { Bookmark, CalendarDays, Check, Lightbulb, RefreshCw, ShoppingBag, Sparkles, type LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { RulesBreakdown } from "@/components/outfit/rules-check";
import { swatchBackground } from "@/components/ui/color-swatches";
import { GradeBadge } from "@/components/ui/grade-badge";
import { analyzeOutfit, canAnalyze, formatGrade, gradeColor, inferFormality, outfitGrade, scoreToGrade } from "@/lib/cabina/analysis";
import { toAiCatalogItem, toAiProfile, toCatalogKeeping } from "@/lib/cabina/catalog";
import { GARMENT_PART_MAX, scoreGarment, type GarmentCheck } from "@/lib/cabina/garment-rules";
import { describeAiError, requestGarmentReview } from "@/lib/client/ai-fetch";
import { useToday } from "@/lib/client/use-today";
import { describeSaveError } from "@/lib/data/garments";
import { useGarments } from "@/lib/data/garments-context";
import { saveOutfit } from "@/lib/data/outfits";
import { useProfile } from "@/lib/data/profile-context";
import { formatShortDate, localDateKey } from "@/lib/dates";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import { formatApproxMXN } from "@/lib/format";
import {
  COLOR_FAMILY_INFO,
  FORMALITY_LABELS,
  GARMENT_CONDITION_INFO,
  GARMENT_TYPES,
  OCCASION_LABELS,
  SEASON_LABELS,
  type GarmentCategory,
  type Season,
} from "@/lib/schemas/enums";
import type { AiCatalogItem } from "@/lib/schemas/api";
import type { Garment } from "@/lib/schemas/garment";
import { garmentReviewMatches, type GarmentCombo, type GarmentReview } from "@/lib/schemas/garment-review";
import { outfitGarmentIds, outfitSignature } from "@/lib/schemas/outfit";
import type { ProfileDraft } from "@/lib/schemas/profile";
import { useOutfitTray } from "@/lib/store/outfit-tray";

const NO_GARMENTS: Garment[] = [];
const NO_GARMENTS_BY_ID: ReadonlyMap<string, Garment> = new Map();
const NO_PROFILE: ProfileDraft = {};

/** "3 prendas de abajo", "1 par de calzado"… */
const PARTNER_LABELS: Readonly<Record<GarmentCategory, [string, string]>> = {
  top: ["prenda de arriba", "prendas de arriba"],
  bottom: ["prenda de abajo", "prendas de abajo"],
  onepiece: ["vestido u overol", "vestidos u overoles"],
  outerwear: ["chamarra o saco", "chamarras o sacos"],
  footwear: ["par de calzado", "pares de calzado"],
  headwear: ["gorra o sombrero", "gorras o sombreros"],
  accessory: ["accesorio", "accesorios"],
};

type Run = { status: "idle" } | { status: "loading" } | { status: "error"; message: string } | { status: "done"; review: GarmentReview };

/** "4.5", "1" (puntos sobre 10). */
function points(value: number): string {
  return (Math.round(value * 10) / 10).toLocaleString("es-MX", { maximumFractionDigits: 1 });
}

/** El clóset que se manda al estilista: el activo más esta prenda, tal como se ve en pantalla. */
function catalogFor(garments: ReadonlyArray<Garment>, garment: Garment): AiCatalogItem[] {
  const own = toAiCatalogItem(garment);
  const list = toCatalogKeeping(garments, [garment.id]).map((item) => (item.id === garment.id ? own : item));
  return list.some((item) => item.id === garment.id) ? list : [...list, own];
}

/**
 * La calificación de las reglas (sin IA) de una prenda frente al clóset activo y los colores de la persona.
 * El servidor calcula la misma con el mismo clóset, así que el número coincide.
 */
export function useGarmentRulesCheck(garment: Garment): { check: GarmentCheck; rulesGrade: number } {
  const garmentsState = useGarments();
  const profileState = useProfile();
  const garments = garmentsState.status === "ready" ? garmentsState.garments : NO_GARMENTS;
  const profile = profileState.status === "ready" ? profileState.profile : NO_PROFILE;
  const check = useMemo(() => {
    const closet = catalogFor(garments, garment).map((item) => ({ item, category: GARMENT_TYPES[item.type] }));
    const target = closet.find((entry) => entry.item.id === garment.id)!;
    return scoreGarment(target, closet, { favoriteColors: profile.favoriteColors ?? [], avoidColors: profile.avoidColors ?? [] });
  }, [garments, garment, profile]);
  return { check, rulesGrade: scoreToGrade(check.score) };
}

/**
 * "Analizar prenda": el estilista de La Cabina (Claude, `CLAUDE_ANALYSIS_MODEL`) la califica con las reglas de moda
 * y explica por qué te queda, sus características, ocasiones, casos de uso, outfits con tu clóset y cómo sacarle provecho.
 */
export function GarmentAnalysis({ garment, onReview }: { garment: Garment; onReview: (review: GarmentReview) => void }) {
  const garmentsState = useGarments();
  const profileState = useProfile();
  const today = useToday();
  const user = useCurrentUser();
  const tray = useOutfitTray();
  const garments = garmentsState.status === "ready" ? garmentsState.garments : NO_GARMENTS;
  const byId = garmentsState.status === "ready" ? garmentsState.byId : NO_GARMENTS_BY_ID;
  const profile = profileState.status === "ready" ? profileState.profile : NO_PROFILE;
  const { check, rulesGrade } = useGarmentRulesCheck(garment);
  const item = useMemo(() => toAiCatalogItem(garment), [garment]);
  const [run, setRun] = useState<Run>({ status: "idle" });
  const [savedCombos, setSavedCombos] = useState<Record<string, string>>({});
  const [comboBusy, setComboBusy] = useState<string | null>(null);
  const [comboError, setComboError] = useState<string | null>(null);
  const loading = run.status === "loading";

  // El análisis de esta sesión o el guardado: el que corresponda a la prenda como está ahora; si ninguno, el más reciente.
  const candidates = [run.status === "done" ? run.review : null, garment.analysis].filter((review): review is GarmentReview => review != null);
  const current = candidates.find((review) => garmentReviewMatches(review, item)) ?? null;
  const shown = current ?? candidates[0] ?? null;
  const stale = shown != null && current == null;

  async function analyze() {
    if (loading || today === "") return;
    setRun({ status: "loading" });
    try {
      const profile = profileState.status === "ready" ? profileState.profile : {};
      const { review: data } = await requestGarmentReview({
        garmentId: garment.id,
        today,
        profile: toAiProfile(profile, new Date()),
        catalog: catalogFor(garments, garment),
      });
      const result: GarmentReview = { ...data, analyzedAt: new Date() };
      setRun({ status: "done", review: result });
      onReview(result);
    } catch (failure) {
      setRun({ status: "error", message: describeAiError(failure) });
    }
  }

  async function saveCombo(combo: GarmentCombo) {
    const signature = outfitSignature(combo.items);
    setComboBusy(signature);
    setComboError(null);
    try {
      const id = await saveOutfit(user.uid, { title: combo.title, items: combo.items, formality: inferFormality(combo.items, byId), season: null });
      setSavedCombos((map) => ({ ...map, [signature]: id }));
    } catch (failure) {
      setComboError(describeSaveError(failure));
    } finally {
      setComboBusy(null);
    }
  }

  const error = run.status === "error" && (
    <p role="alert" className="text-sm text-danger">
      {run.message}
    </p>
  );
  const totalPartners = check.partners.reduce((sum, group) => sum + group.ids.length, 0);

  if (!shown) {
    return (
      <section aria-label="Análisis de la prenda" className="flex flex-col gap-3 border border-line p-4">
        <div className="flex items-start gap-2.5">
          <Sparkles aria-hidden className="mt-0.5 size-5 shrink-0 text-accent" />
          <div className="min-w-0">
            <p className="font-semibold">El estilista de La Cabina</p>
            <p className="text-xs text-muted">
              La revisa con las reglas de moda y te dice su calificación, por qué te queda, sus características, para qué
              ocasiones sirve y qué outfits armar con ella usando tu clóset.
            </p>
          </div>
        </div>
        <p className="text-xs">
          <span className="font-semibold">Reglas de La Cabina:</span> <GradeBadge grade={rulesGrade} />
          /10 · combina con {totalPartners === 1 ? "1 prenda" : `${totalPartners} prendas`} de tu clóset
        </p>
        {!garment.condition && <p className="text-xs text-muted">Marca su estado (nueva, usada o vieja) al editarla: cuenta para la calificación.</p>}
        {loading ? (
          <Scanning />
        ) : (
          <Button variant="accent" onClick={() => void analyze()} disabled={today === ""}>
            <Sparkles className="size-4" /> Analizar prenda
          </Button>
        )}
        {error}
        <p className="text-[11px] text-muted">Usa IA (Claude) con las fichas de tus prendas, sin fotos: cuesta entre 15 y 35 centavos.</p>
      </section>
    );
  }

  const combos = shown.combos.filter((combo) => outfitGarmentIds(combo.items).every((id) => byId.has(id)));

  return (
    <section aria-label="Análisis de la prenda" className="flex flex-col border border-line">
      <div className="score-screen flex items-center justify-between gap-4 px-4 py-3.5 font-mono" data-tone={gradeColor(shown.grade)}>
        {loading ? <span aria-hidden className="crt-sweep" /> : <span key={`${shown.fingerprint}-${shown.grade}`} aria-hidden className="score-sweep" />}
        <div className="relative min-w-0">
          <p className="text-[10px] uppercase tracking-[0.3em] opacity-75">Estilista de La Cabina</p>
          <p role={loading ? "status" : undefined} className="mt-1 text-sm font-bold uppercase tracking-wide">
            {loading ? "Analizando de nuevo…" : shown.verdict}
          </p>
          <p className="mt-0.5 text-[11px] uppercase opacity-75">Reglas {formatGrade(shown.rulesGrade)}</p>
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
        {stale && (
          <div className="flex flex-col gap-2 border border-brass/70 bg-cream/40 p-3 text-sm sm:flex-row sm:items-center">
            <p className="flex-1">La prenda cambió desde este análisis (su ficha o su estado).</p>
            <Button size="sm" variant="accent" onClick={() => void analyze()} disabled={loading}>
              {loading ? "Analizando…" : "Volver a analizar"}
            </Button>
          </div>
        )}
        {error}

        {shown.description && <p className="text-sm leading-relaxed text-ink/85">{shown.description}</p>}
        <ReviewList title="Por qué te queda" items={shown.whyItWorks} icon={Check} />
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

        <div>
          <SectionTitle>Outfits con tu clóset</SectionTitle>
          {combos.length === 0 ? (
            <p className="mt-1.5 text-sm text-muted">
              No salió un outfit completo con tu clóset que cumpla las reglas. Prueba en{" "}
              <Link href="/cabina" className="font-semibold text-ink underline">
                La Cabina
              </Link>{" "}
              o revisa los consejos de abajo.
            </p>
          ) : (
            <ul className="mt-2 flex flex-col gap-3">
              {combos.map((combo) => {
                const signature = outfitSignature(combo.items);
                return (
                  <li key={signature}>
                    <ComboCard
                      combo={combo}
                      garment={garment}
                      byId={byId}
                      today={today}
                      profile={profile}
                      savedId={savedCombos[signature] ?? null}
                      saving={comboBusy === signature}
                      onTray={() => {
                        tray.replace(combo.items);
                        tray.setOpen(true);
                      }}
                      onSave={() => void saveCombo(combo)}
                    />
                  </li>
                );
              })}
            </ul>
          )}
          {comboError && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {comboError}
            </p>
          )}
        </div>

        <ReviewList title="Para sacarle provecho" items={shown.tips} icon={Lightbulb} accent />

        <details className="border-t border-line pt-3">
          <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide">Desglose de las reglas (sin IA)</summary>
          <div className="mt-3">
            <GarmentRulesBreakdown check={check} seasons={garment.seasons} />
          </div>
        </details>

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
          {!stale && (
            <Button size="sm" variant="secondary" onClick={() => void analyze()} disabled={loading}>
              <RefreshCw className={cn("size-3.5", loading && "animate-spin motion-reduce:animate-none")} />
              {loading ? "Analizando…" : "Volver a analizar"}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

type ComboCardProps = {
  combo: GarmentCombo;
  garment: Garment;
  byId: ReadonlyMap<string, Garment>;
  today: string;
  profile: ProfileDraft;
  savedId: string | null;
  saving: boolean;
  onTray: () => void;
  onSave: () => void;
};

/**
 * Un outfit que propuso el estilista con la prenda. Su número es la calificación de las reglas de moda (sin IA):
 * el servidor lo califica para la formalidad de la prenda y sin temporada. Aquí se vuelve a calcular igual,
 * con el clóset y los colores de ahora, para poder explicar de dónde sale.
 */
function ComboCard({ combo, garment, byId, today, profile, savedId, saving, onTray, onSave }: ComboCardProps) {
  const check = useMemo(
    () => (canAnalyze(combo.items, byId) ? analyzeOutfit(combo.items, byId, { formality: garment.formality, season: null, today, profile }) : null),
    [combo.items, byId, garment.formality, today, profile],
  );
  const grade = check ? outfitGrade(check) : combo.rulesGrade;
  const changed = check != null && Math.abs(grade - combo.rulesGrade) >= 0.05;

  return (
    <div className="flex flex-col gap-2 border border-line p-3">
      <div className="flex gap-1.5">
        {outfitGarmentIds(combo.items).map((id) => {
          const piece = byId.get(id);
          return piece ? (
            <Link
              key={id}
              href={`/closet/${id}`}
              aria-label={piece.name}
              className={cn("relative h-16 w-12 shrink-0 overflow-hidden bg-surface", id === garment.id && "ring-2 ring-accent")}
            >
              <Image src={piece.photos[0].thumbUrl} alt="" fill unoptimized sizes="48px" className="object-cover" />
            </Link>
          ) : null;
        })}
      </div>
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">{combo.title}</p>
        <GradeBadge grade={grade} ok={check?.ok ?? true} title="Calificación de las reglas de moda (sin IA)" />
      </div>
      {combo.reason && <p className="text-sm text-ink/80">{combo.reason}</p>}
      {check && (
        <details>
          <summary className="cursor-pointer text-xs font-semibold text-muted hover:text-ink">¿De dónde sale el {formatGrade(grade)}?</summary>
          <div className="mt-2 flex flex-col gap-3 border-l-2 border-line pl-3">
            <p className="text-xs text-muted">
              Es la calificación de las reglas de La Cabina (sin IA): el estilista eligió las prendas, pero no le pone número a
              cada outfit. Se califica para {FORMALITY_LABELS[garment.formality].toLowerCase()}, la formalidad de esta prenda, y
              sin temporada. Sale de sumar estos puntos (hasta 10):
            </p>
            {changed && (
              <p className="text-xs text-muted">
                Al analizar la prenda salió {formatGrade(combo.rulesGrade)}: cambió porque editaste alguna de sus prendas o tus
                colores favoritos.
              </p>
            )}
            <RulesBreakdown check={check} items={combo.items} byId={byId} target={garment.formality} />
          </div>
        </details>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={onTray}>
          <ShoppingBag className="size-3.5" /> A la charola
        </Button>
        {savedId ? (
          <Link href={`/outfits/${savedId}`} className="flex items-center gap-1 text-xs font-semibold text-success underline">
            <Check className="size-3.5" /> Guardado · ver outfit
          </Link>
        ) : (
          <Button size="sm" onClick={onSave} disabled={saving}>
            <Bookmark className="size-3.5" /> {saving ? "Guardando…" : "Guardar outfit"}
          </Button>
        )}
      </div>
    </div>
  );
}

/** De dónde sale la calificación de las reglas de la prenda (sin IA). */
export function GarmentRulesBreakdown({ check, seasons }: { check: GarmentCheck; seasons: ReadonlyArray<Season> }) {
  const partnerText = check.partners
    .map((group) => {
      const [singular, plural] = PARTNER_LABELS[group.category];
      return `${group.ids.length} ${group.ids.length === 1 ? singular : plural}`;
    })
    .join(" · ");
  const accent = check.accent;
  const colorText = [
    accent == null ? "Neutro: combina con casi todo." : accent === "multicolor" ? "Multicolor: pide lo demás neutro." : `Color protagonista: ${COLOR_FAMILY_INFO[accent].label.toLowerCase()}.`,
    check.favorite ? "Es de tus colores favoritos." : null,
    check.avoided ? "Tiene un color que evitas." : null,
  ]
    .filter(Boolean)
    .join(" ");
  const condition = check.condition ? GARMENT_CONDITION_INFO[check.condition] : null;

  return (
    <dl className="flex flex-col divide-y divide-line text-sm">
      <Factor label="Combinaciones" value={`${points(check.parts.combos)} / ${GARMENT_PART_MAX.combos}`} detail={`Según las reglas combina con: ${partnerText}.`} />
      <Factor
        label="Color"
        value={`${points(check.parts.color)} / ${GARMENT_PART_MAX.color}`}
        danger={check.avoided}
        detail={
          <>
            {accent && (
              <span
                aria-hidden
                className="mr-1 inline-block size-2.5 rounded-full border border-black/15 align-[-1px]"
                style={{ background: swatchBackground(accent) }}
              />
            )}
            {colorText}
          </>
        }
      />
      <Factor
        label="Estampado"
        value={`${points(check.parts.pattern)} / ${GARMENT_PART_MAX.pattern}`}
        detail={check.quietPattern ? "No compite: va con todo." : "Protagonista: va mejor con prendas lisas."}
      />
      <Factor
        label="Temporada"
        value={`${points(check.parts.season)} / ${GARMENT_PART_MAX.season}`}
        detail={check.allYear ? "Sirve todo el año." : `Solo para ${seasons.map((season) => SEASON_LABELS[season].toLowerCase()).join(" y ")}.`}
      />
      <Factor
        label="Estado"
        value={`${points(check.parts.condition)} / ${GARMENT_PART_MAX.condition}`}
        detail={condition ? `${condition.label}: ${condition.hint.toLowerCase()}.` : "Sin registrar: márcalo al editar la prenda."}
      />
    </dl>
  );
}

function Factor({ label, value, detail, danger }: { label: string; value: string; detail: ReactNode; danger?: boolean }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-2 first:pt-0 last:pb-0">
      <dt className="font-semibold">{label}</dt>
      <dd className={cn("row-span-2 font-mono text-sm font-bold tabular-nums", danger && "text-danger")}>{value}</dd>
      <dd className="text-xs text-muted">{detail}</dd>
    </div>
  );
}

function Scanning() {
  return (
    <div role="status" className="score-screen flex flex-col gap-1 px-4 py-3.5 font-mono">
      <span aria-hidden className="crt-sweep" />
      <p className="relative text-[10px] uppercase tracking-[0.3em] opacity-75">Estilista de La Cabina</p>
      <p className="relative text-sm font-bold uppercase tracking-wide">
        Analizando tu prenda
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
        {items.map((entry) => (
          <li key={entry} className="flex gap-2">
            <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", accent ? "text-accent" : "text-muted")} />
            {entry}
          </li>
        ))}
      </ul>
    </div>
  );
}
