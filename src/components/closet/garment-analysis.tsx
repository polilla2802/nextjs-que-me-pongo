"use client";

import { Bookmark, Check, RefreshCw, ShoppingBag, Sparkles } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { SectionTitle } from "@/components/outfit/review-panel";
import { RulesBreakdown } from "@/components/outfit/rules-check";
import { swatchBackground } from "@/components/ui/color-swatches";
import { GradeBadge } from "@/components/ui/grade-badge";
import { analyzeCombo, formatGrade, inferFormality, outfitGrade, scoreToGrade } from "@/lib/cabina/analysis";
import { toAiCatalogItem, toAiProfile, toCatalogKeeping } from "@/lib/cabina/catalog";
import { GARMENT_GROUP_MAX, GARMENT_ADJUSTMENTS, scoreGarment, type GarmentCheck, type GarmentPartKey } from "@/lib/cabina/garment-rules";
import { describeAiError, requestGarmentReview } from "@/lib/client/ai-fetch";
import { inLaundry } from "@/lib/closet/laundry";
import { useToday } from "@/lib/client/use-today";
import { describeSaveError } from "@/lib/data/garments";
import { useGarments } from "@/lib/data/garments-context";
import { saveOutfit } from "@/lib/data/outfits";
import { useProfile } from "@/lib/data/profile-context";
import { formatShortDate, localDateKey } from "@/lib/dates";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import { formatApproxMXN } from "@/lib/format";
import { describeConditionScore } from "@/lib/schemas/condition";
import {
  COLOR_FAMILY_INFO,
  FIT_PREFERENCE_LABELS,
  FORMALITY_LABELS,
  GARMENT_CONDITION_INFO,
  GARMENT_TYPES,
  SEASON_LABELS,
  STYLE_LABELS,
  UNDERTONE_INFO,
  type GarmentCategory,
  type Season,
} from "@/lib/schemas/enums";
import type { AiCatalogItem } from "@/lib/schemas/api";
import { GARMENT_FIT_LABELS, type Garment } from "@/lib/schemas/garment";
import { garmentReviewMismatch, type GarmentCombo, type GarmentReview } from "@/lib/schemas/garment-review";
import { RULES_VERSION } from "@/lib/schemas/rules-version";
import { outfitGarmentIds, outfitSignature } from "@/lib/schemas/outfit";
import type { ProfileDraft } from "@/lib/schemas/profile";
import { useOutfitTray } from "@/lib/store/outfit-tray";
import { ComboPreview, GarmentReviewDetails, GarmentReviewScreen, GarmentReviewTips } from "./garment-review-panel";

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
 * La calificación de las reglas (sin IA) de una prenda frente al clóset activo y el perfil de la persona (sus colores,
 * su subtono, cómo le gusta que le quede la ropa y sus estilos). El servidor calcula la misma con el mismo clóset y
 * perfil, así que el número coincide.
 */
export function useGarmentRulesCheck(garment: Garment): { check: GarmentCheck; rulesGrade: number } {
  const garmentsState = useGarments();
  const profileState = useProfile();
  const garments = garmentsState.status === "ready" ? garmentsState.garments : NO_GARMENTS;
  const profile = profileState.status === "ready" ? profileState.profile : NO_PROFILE;
  const check = useMemo(() => {
    const closet = catalogFor(garments, garment).map((item) => ({ item, category: GARMENT_TYPES[item.type] }));
    const target = closet.find((entry) => entry.item.id === garment.id)!;
    return scoreGarment(target, closet, {
      favoriteColors: profile.favoriteColors ?? [],
      avoidColors: profile.avoidColors ?? [],
      undertone: profile.undertone,
      fitPreference: profile.fitPreference,
      styles: profile.styles ?? [],
    });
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
  const current = candidates.find((review) => garmentReviewMismatch(review, item) == null) ?? null;
  const shown = current ?? candidates[0] ?? null;
  const staleReason = shown != null && current == null ? garmentReviewMismatch(shown, item) : null;
  const stale = staleReason != null;

  async function analyze() {
    if (loading || today === "") return;
    setRun({ status: "loading" });
    try {
      const profile = profileState.status === "ready" ? profileState.profile : {};
      const catalog = catalogFor(garments, garment);
      const inCatalog = new Set(catalog.map((entry) => entry.id));
      const { review: data } = await requestGarmentReview({
        garmentId: garment.id,
        today,
        profile: toAiProfile(profile, new Date()),
        catalog,
        // Cuentan para la calificación, pero el estilista no las propone en los outfits.
        unavailableIds: garments
          .filter((other) => other.id !== garment.id && inLaundry(other) && inCatalog.has(other.id))
          .map((other) => other.id),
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
        {!garment.condition && garment.conditionScore == null && (
          <p className="text-xs text-muted">Marca su estado (nueva, usada o vieja, o del 1 al 10) al editarla: cuenta para la calificación.</p>
        )}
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
      <GarmentReviewScreen review={shown} loading={loading} sweepKey={`${shown.fingerprint}-${shown.grade}`} />

      <div className="flex flex-col gap-4 p-4">
        {stale && (
          <div className="flex flex-col gap-2 border border-brass/70 bg-cream/40 p-3 text-sm sm:flex-row sm:items-center">
            <p className="flex-1">
              {staleReason === "reglas"
                ? "Cambiamos las reglas con que se califica: este análisis es de antes. Vuelve a analizarla para ver su calificación nueva."
                : "La prenda cambió desde este análisis (su ficha o su estado)."}
            </p>
            <Button size="sm" variant="accent" onClick={() => void analyze()} disabled={loading}>
              {loading ? "Analizando…" : "Volver a analizar"}
            </Button>
          </div>
        )}
        {error}

        <GarmentReviewDetails review={shown} />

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
                      rulesChanged={shown.rulesVersion !== RULES_VERSION}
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

        <GarmentReviewTips tips={shown.tips} />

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
  /** El análisis es de otra versión de las reglas (por eso su número puede no coincidir). */
  rulesChanged: boolean;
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
function ComboCard({ combo, rulesChanged, garment, byId, today, profile, savedId, saving, onTray, onSave }: ComboCardProps) {
  const check = useMemo(
    () => analyzeCombo(combo.items, byId, garment.formality, { today, profile }),
    [combo.items, byId, garment.formality, today, profile],
  );
  const grade = check ? outfitGrade(check) : combo.rulesGrade;
  const changed = check != null && Math.abs(grade - combo.rulesGrade) >= 0.05;
  const pieces = outfitGarmentIds(combo.items).flatMap((id) => {
    const piece = byId.get(id);
    return piece ? [{ key: id, name: piece.name, thumbUrl: piece.photos[0].thumbUrl, main: id === garment.id, href: `/closet/${id}` }] : [];
  });

  return (
    <ComboPreview title={combo.title} reason={combo.reason} grade={grade} ok={check?.ok ?? true} pieces={pieces}>
      {check && (
        <details>
          <summary className="cursor-pointer text-xs font-semibold text-muted hover:text-ink">¿De dónde sale el {formatGrade(grade)}?</summary>
          <div className="mt-2 flex flex-col gap-3 border-l-2 border-line pl-3">
            <p className="text-xs text-muted">
              Es la calificación de las reglas de La Cabina (sin IA): el estilista eligió las prendas, pero no le pone número a
              cada outfit. Se revisa sin temporada y cuidando que no se aleje de{" "}
              {FORMALITY_LABELS[garment.formality].toLowerCase()}, la formalidad de esta prenda. Sale de sumar estos puntos
              (hasta 10):
            </p>
            {changed && (
              <p className="text-xs text-muted">
                Al analizar la prenda salió {formatGrade(combo.rulesGrade)}:{" "}
                {rulesChanged
                  ? "cambió porque ahora se califica con las reglas nuevas."
                  : "cambió porque editaste alguna de sus prendas o tu perfil."}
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
    </ComboPreview>
  );
}

/** De dónde sale la calificación de las reglas de la prenda (sin IA): qué tan versátil es y qué tan bien te queda. */
export function GarmentRulesBreakdown({ check, seasons }: { check: GarmentCheck; seasons: ReadonlyArray<Season> }) {
  const partnerText = check.partners
    .map((group) => {
      const [singular, plural] = PARTNER_LABELS[group.category];
      return `${group.ids.length} ${group.ids.length === 1 ? singular : plural}`;
    })
    .join(" · ");
  const accent = check.accent;
  const easyText = [
    accent == null ? "Neutra: combina con casi todo." : accent === "multicolor" ? "Multicolor: pide lo demás neutro." : `Color protagonista: ${COLOR_FAMILY_INFO[accent].label.toLowerCase()}.`,
    check.quietPattern ? "Sin estampado que compita." : "Estampado protagonista: va mejor con prendas lisas.",
  ].join(" ");
  const tone = check.undertone ? UNDERTONE_INFO[check.undertone].label.toLowerCase() : "";
  const colorsText = check.avoided
    ? `Tiene un color que evitas: no suma y resta ${points(GARMENT_ADJUSTMENTS.avoided)} punto aparte.`
    : check.parts.colors == null
      ? "Agrega tus colores favoritos o tu subtono en tu perfil para que cuente."
      : [
          check.favorite ? "Es de tus colores favoritos." : null,
          check.flattering === true ? `Cerca de la cara favorece tu subtono ${tone}.` : null,
          check.flattering === false ? `No es de los colores que mejor le van a tu subtono ${tone}.` : null,
        ]
          .filter(Boolean)
          .join(" ") || "No es de tus colores favoritos.";
  const fit = check.fitMatch;
  const fitText = (() => {
    const own = check.garmentFit ? GARMENT_FIT_LABELS[check.garmentFit].toLowerCase() : null;
    const wanted = check.fitPreference ? FIT_PREFERENCE_LABELS[check.fitPreference].toLowerCase() : null;
    if (fit === "igual") return `Es ${own}, como te gusta.`;
    if (fit === "vecino") return `Es ${own} y te gusta ${wanted}: se acerca.`;
    if (fit === "opuesto") return `Es ${own} y te gusta ${wanted}.`;
    return "Sin corte en su ficha o sin cómo te gusta que te quede en tu perfil: no cuenta.";
  })();
  const styleText =
    check.styleMatch == null
      ? "Sin estilos en su ficha o en tu perfil: no cuenta."
      : check.styleMatch
        ? `Va con tu estilo (${check.sharedStyles.map((style) => STYLE_LABELS[style].toLowerCase()).join(", ")}).`
        : "No es de tus estilos.";
  const condition = check.condition ? GARMENT_CONDITION_INFO[check.condition] : null;
  const conditionText = [
    check.conditionScore != null
      ? `${check.conditionScore}/10: ${describeConditionScore(check.conditionScore).toLowerCase()}${condition ? ` (${condition.label.toLowerCase()})` : ""}.`
      : "Sin registrar (cuenta como buen estado): márcalo al editar la prenda.",
    check.wornOut ? `Gastada: resta ${points(GARMENT_ADJUSTMENTS.wornOut)} punto aparte.` : null,
  ]
    .filter(Boolean)
    .join(" ");
  const part = (key: GarmentPartKey) => (check.parts[key] == null ? "—" : `${points(check.parts[key])} / ${points(check.maxPoints[key])}`);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="flex justify-between text-xs font-semibold uppercase tracking-wide">
          <span>Versátil</span>
          <span className="font-mono tabular-nums">
            {points(check.versatility)} / {GARMENT_GROUP_MAX}
          </span>
        </p>
        <dl className="mt-2 flex flex-col divide-y divide-line text-sm">
          <Factor label="Combinaciones" value={part("combos")} detail={`Según las reglas combina con: ${partnerText}.`} />
          <Factor
            label="Temporada"
            value={part("season")}
            detail={check.allYear ? "Sirve todo el año." : `Solo para ${seasons.map((season) => SEASON_LABELS[season].toLowerCase()).join(" y ")}.`}
          />
          <Factor
            label="Fácil de combinar"
            value={part("easy")}
            detail={
              <>
                {accent && (
                  <span
                    aria-hidden
                    className="mr-1 inline-block size-2.5 rounded-full border border-black/15 align-[-1px]"
                    style={{ background: swatchBackground(accent) }}
                  />
                )}
                {easyText}
              </>
            }
          />
        </dl>
      </div>
      <div>
        <p className="flex justify-between text-xs font-semibold uppercase tracking-wide">
          <span>Te queda</span>
          <span className="font-mono tabular-nums">
            {points(check.flatters)} / {GARMENT_GROUP_MAX}
          </span>
        </p>
        <dl className="mt-2 flex flex-col divide-y divide-line text-sm">
          <Factor label="Tus colores" value={part("colors")} danger={check.avoided} detail={colorsText} />
          <Factor label="Corte" value={part("fit")} detail={fitText} />
          <Factor label="Tu estilo" value={part("style")} detail={styleText} />
          <Factor label="Estado" value={part("condition")} danger={check.wornOut} detail={conditionText} />
        </dl>
      </div>
      <p className="text-[11px] text-muted">
        Lo que no aplica (por ejemplo, sin subtono en tu perfil) no cuenta: sus puntos se reparten entre lo demás de &ldquo;Te queda&rdquo;.
      </p>
    </div>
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
