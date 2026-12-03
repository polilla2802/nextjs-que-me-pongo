import { COLOR_FAMILY_INFO, FORMALITIES, FORMALITY_LABELS, type ColorFamily, type Formality, type Season } from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import { garmentReviewMatches, type GarmentReview } from "@/lib/schemas/garment-review";
import {
  hasOutfitBase,
  outfitGarmentIds,
  pruneOutfit,
  reviewMatches,
  type OutfitItems,
  type OutfitReview,
  type SavedOutfit,
} from "@/lib/schemas/outfit";
import type { ProfileDraft } from "@/lib/schemas/profile";
import { toAiCatalogItem } from "./catalog";
import {
  accentColor,
  FORMALITY_RANK,
  HARD_RULES,
  scoreOutfit,
  type ColorAnalysis,
  type RuleCheck,
  type RuleEntry,
} from "./outfit-rules";

/**
 * "Analizar mi outfit": califica cualquier outfit (de La Cabina o armado a mano) con las reglas
 * de moda de `outfit-rules.ts`, en el navegador y sin IA. Aquí se traducen las prendas del clóset
 * a fichas para las reglas y el resultado a textos para la pantalla.
 */

/** Para qué se califica el outfit: la ocasión y los gustos de color de la persona. */
export type OutfitContext = {
  formality: Formality;
  season: Season | null;
  /** Hoy (AAAA-MM-DD), para la rotación. */
  today: string;
  profile: Pick<ProfileDraft, "favoriteColors" | "avoidColors">;
};

/** Fichas para las reglas de las prendas del outfit que siguen existiendo (las archivadas cuentan). */
export function outfitRuleEntries(items: OutfitItems, byId: ReadonlyMap<string, Garment>): Map<string, RuleEntry> {
  const entries = new Map<string, RuleEntry>();
  for (const id of outfitGarmentIds(items)) {
    const garment = byId.get(id);
    if (garment) entries.set(id, { item: toAiCatalogItem(garment), category: garment.category });
  }
  return entries;
}

/** Solo se califica un outfit con base completa (arriba + abajo, o una pieza) de prendas que existan. */
export function canAnalyze(items: OutfitItems, byId: ReadonlyMap<string, Garment>): boolean {
  return hasOutfitBase(pruneOutfit(items, (id) => byId.has(id)));
}

/** La formalidad que mejor describe la ropa del outfit (el promedio, redondeado); casual si no hay ropa. */
export function inferFormality(items: OutfitItems, byId: ReadonlyMap<string, Garment>): Formality {
  const ranks = outfitGarmentIds(items)
    .map((id) => byId.get(id))
    .filter((garment): garment is Garment => garment != null && garment.category !== "accessory")
    .map((garment) => FORMALITY_RANK[garment.formality]);
  if (!ranks.length) return "casual";
  return FORMALITIES[Math.round(ranks.reduce((sum, rank) => sum + rank, 0) / ranks.length)];
}

/**
 * El análisis guardado del estilista, si sigue correspondiendo a las prendas que existen, la formalidad
 * (la elegida o la que sugieren sus prendas) y la temporada del outfit; null si es de una versión anterior.
 */
export function currentReview(
  outfit: Pick<SavedOutfit, "analysis" | "items" | "formality" | "season">,
  byId: ReadonlyMap<string, Garment>,
): OutfitReview | null {
  if (!outfit.analysis) return null;
  const items = pruneOutfit(outfit.items, (id) => byId.has(id));
  return reviewMatches(outfit.analysis, items, outfit.formality ?? inferFormality(items, byId), outfit.season) ? outfit.analysis : null;
}

/** Califica un outfit con las reglas de moda de La Cabina. */
export function analyzeOutfit(items: OutfitItems, byId: ReadonlyMap<string, Garment>, context: OutfitContext): RuleCheck {
  return scoreOutfit(items, outfitRuleEntries(items, byId), {
    formality: context.formality,
    season: context.season,
    today: context.today,
    profile: { favoriteColors: context.profile.favoriteColors ?? [], avoidColors: context.profile.avoidColors ?? [] },
  });
}

/**
 * Un outfit que propuso el estilista al analizar una prenda, calificado como lo hace el servidor: para la formalidad
 * de la prenda y sin temporada. null si ya no tiene base completa.
 */
export function analyzeCombo(
  items: OutfitItems,
  byId: ReadonlyMap<string, Garment>,
  formality: Formality,
  { today, profile }: Pick<OutfitContext, "today" | "profile">,
): RuleCheck | null {
  return canAnalyze(items, byId) ? analyzeOutfit(items, byId, { formality, season: null, today, profile }) : null;
}

/**
 * Calificación de 0 a 10 con un decimal. Es la del outfit en sí: no baja por haber usado
 * sus prendas hace poco (eso solo cuenta para que La Cabina rote al elegir opciones).
 */
export function outfitGrade(check: Pick<RuleCheck, "styleScore">): number {
  return scoreToGrade(check.styleScore);
}

/** Un puntaje de 0 a 1 como calificación de 0 a 10 con un decimal. */
export function scoreToGrade(score: number): number {
  return Math.round(score * 100) / 10;
}

/**
 * Hasta dónde puede mover el estilista (Claude) la calificación de las reglas. Puede bajarla hasta 2 puntos
 * o subirla 1 por lo que las reglas no ven (cortes, cuerpo, estilos, texturas). Si rompe una regla dura,
 * no pasa de 5.9 y puede bajar hasta 4 puntos.
 */
export function reviewGradeRange(rulesGrade: number, rulesOk: boolean): { min: number; max: number } {
  const round = (value: number) => Math.round(value * 10) / 10;
  if (!rulesOk) {
    const max = 5.9;
    return { min: round(Math.min(Math.max(0, rulesGrade - 4), max)), max };
  }
  return { min: round(Math.max(0, rulesGrade - 2)), max: round(Math.min(10, rulesGrade + 1)) };
}

/** "8.5", "10" */
export function formatGrade(grade: number): string {
  return grade.toLocaleString("es-MX", { maximumFractionDigits: 1 });
}

export type GradeColor = "red" | "orange" | "yellow" | "green";

/**
 * El color de una calificación, según el número que se ve (a un decimal): de 0 a 2.5 rojo, de 2.5 a 5 naranja,
 * de 5 a 7.5 amarillo y de 7.5 a 10 verde (cada límite ya cuenta para el color de arriba).
 * Un outfit que rompe una regla dura va en rojo aunque su número sea más alto.
 */
export function gradeColor(grade: number, ok = true): GradeColor {
  if (!ok) return "red";
  const shown = Math.round(grade * 10) / 10;
  if (shown < 2.5) return "red";
  if (shown < 5) return "orange";
  if (shown < 7.5) return "yellow";
  return "green";
}

/** El análisis guardado del estilista para la prenda, si corresponde a su ficha y su estado actuales; null si es de antes. */
export function currentGarmentReview(garment: Garment): GarmentReview | null {
  return garment.analysis && garmentReviewMatches(garment.analysis, toAiCatalogItem(garment)) ? garment.analysis : null;
}

export type GradeTone = "great" | "good" | "fair" | "poor" | "broken";

export function gradeVerdict(check: Pick<RuleCheck, "ok" | "styleScore">): { label: string; tone: GradeTone } {
  if (!check.ok) return { label: "No pasa las reglas", tone: "broken" };
  const grade = outfitGrade(check);
  if (grade >= 9) return { label: "Impecable", tone: "great" };
  if (grade >= 7.5) return { label: "Muy bien", tone: "good" };
  if (grade >= 6) return { label: "Va bien", tone: "fair" };
  return { label: "Necesita ajustes", tone: "poor" };
}

/** "a", "a y b", "a, b y c" (o con "o"). */
export function joinList(values: ReadonlyArray<string>, conjunction: "y" | "o" = "y"): string {
  if (values.length <= 1) return values[0] ?? "";
  return `${values.slice(0, -1).join(", ")} ${conjunction} ${values.at(-1)}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const colorName = (family: ColorFamily) => COLOR_FAMILY_INFO[family].label.toLowerCase();

/** Cómo se llevan los colores del outfit, en una frase. */
export function describeColors(colors: ColorAnalysis): string {
  const names = colors.accents.map(colorName);
  const pair = `${capitalize(names[0] ?? "")} y ${names[1] ?? ""}`;
  switch (colors.relation) {
    case "neutros":
      return "Solo neutros: combinan con todo.";
    case "un_color":
      return `Neutros con un color protagonista (${names[0]}).`;
    case "analogos":
      return `${pair} son vecinos en el círculo cromático: armonizan.`;
    case "complementarios":
      return `${pair} son complementarios: contrastan bien.`;
    case "triada":
      return `${pair} forman una tríada: se vale, pero es arriesgado.`;
    case "choque":
      return `${pair} chocan entre sí.`;
    case "tres_colores":
      return `Tres colores protagonistas (${joinList(names)}): es mucho.`;
    case "demasiados":
      return `Demasiados colores protagonistas (${names.length}).`;
    case "multicolor":
      return colors.accents.length === 1 ? "Una prenda multicolor con todo lo demás neutro." : "La prenda multicolor compite con otros colores.";
  }
}

const MAX_TIPS = 3;

/** Qué cambiar para subirle (lo que más pesa primero; máximo 3). */
export function outfitTips(
  check: RuleCheck,
  items: OutfitItems,
  byId: ReadonlyMap<string, Garment>,
  context: Pick<OutfitContext, "formality">,
): string[] {
  const tips: string[] = [];
  const { breakdown } = check;
  const nameOf = (id: string | undefined) => (id ? byId.get(id)?.name : undefined) ?? "esa prenda";
  const wanted = FORMALITY_RANK[context.formality];
  const clothes = outfitGarmentIds(items)
    .map((id) => byId.get(id))
    .filter((garment): garment is Garment => garment != null && garment.category !== "accessory");
  const distance = (garment: Garment) => Math.abs(FORMALITY_RANK[garment.formality] - wanted);
  const farthest = clothes.reduce<Garment | null>((best, garment) => (distance(garment) > (best ? distance(best) : 0) ? garment : best), null);
  const towards = (garment: Garment) => (FORMALITY_RANK[garment.formality] > wanted ? "más formal" : "más casual");

  if (farthest && (check.broken.includes(HARD_RULES.opposite) || check.broken.includes(HARD_RULES.formality))) {
    tips.push(`Cambia ${farthest.name} (${FORMALITY_LABELS[farthest.formality].toLowerCase()}) por algo ${towards(farthest)}.`);
  }
  if (check.broken.includes(HARD_RULES.prints)) {
    tips.push(`Deja solo una prenda estampada: ${joinList(breakdown.printedIds.map(nameOf))} compiten.`);
  }
  if (check.broken.includes(HARD_RULES.coat)) {
    tips.push(`Para verano, quita ${nameOf(items.outerwear)} o cámbialo por algo ligero.`);
  }
  if (!breakdown.hasShoes) tips.push("Agrega calzado: sube 1 punto.");
  if (breakdown.avoidedIds.length) {
    const many = breakdown.avoidedIds.length > 1;
    tips.push(
      `${capitalize(joinList(breakdown.avoidedIds.map(nameOf)))} ${many ? "tienen colores" : "tiene un color"} que evitas: cada una resta 1.5 puntos.`,
    );
  }
  const entries = outfitRuleEntries(items, byId);
  const coloredNames = joinList(
    clothes
      .filter((garment) => {
        const entry = entries.get(garment.id);
        return entry != null && accentColor(entry) != null;
      })
      .map((garment) => garment.name),
    "o",
  );
  if (breakdown.colors.relation === "choque" || breakdown.colors.relation === "triada" || breakdown.colors.relation === "tres_colores") {
    tips.push(`Cambia ${coloredNames} por una prenda neutra (negro, blanco, gris, beige o mezclilla).`);
  } else if (breakdown.colors.relation === "demasiados") {
    tips.push("Deja uno o dos colores protagonistas y lo demás en neutros.");
  } else if (breakdown.colors.relation === "multicolor" && breakdown.colors.accents.length > 1) {
    tips.push("Deja la prenda multicolor como la única nota de color y lo demás en neutros.");
  }
  if (!check.broken.length && farthest && breakdown.formalityFit < 0.9) {
    tips.push(
      `Para ${FORMALITY_LABELS[context.formality].toLowerCase()}, ${farthest.name} es ${FORMALITY_LABELS[farthest.formality].toLowerCase()}: algo ${towards(farthest)} lo afinaría.`,
    );
  }
  return tips.slice(0, MAX_TIPS);
}
