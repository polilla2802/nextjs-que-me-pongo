import type { AiProfile } from "@/lib/schemas/api";
import type { ColorFamily, FitPreference, GarmentCategory, GarmentCondition, Style } from "@/lib/schemas/enums";
import type { GarmentFit } from "@/lib/schemas/garment";
import { conditionScoreOf, isWornOut } from "@/lib/schemas/condition";
import {
  accentColor,
  FACE_CATEGORIES,
  FORMALITY_RANK,
  isQuietPattern,
  PALETTE_MISS,
  pairHarmony,
  undertoneOf,
  undertoneSignal,
  type RuleEntry,
} from "./outfit-rules";

/**
 * Las reglas de moda de La Cabina (capa 1) aplicadas a UNA prenda. La calificación sale en dos mitades de 5 puntos:
 * - Versátil: con cuántas prendas de tu clóset arma un outfit (con las mismas reglas que los outfits), si sirve todo
 *   el año y qué tan fácil se combinan su color y su estampado.
 * - Te queda: qué tan bien va contigo según tu perfil: tus colores favoritos y tu subtono (si va cerca de la cara),
 *   el corte que te gusta, tus estilos y su estado.
 * Así una prenda con personalidad que te favorece puede calificar tan alto como un básico.
 * Es la calificación de partida del estilista (`/api/ai/garment-review`) y el desglose gratis en pantalla.
 */

/**
 * Con qué otras prendas se arma un outfit con esta. `base` son las indispensables para completarlo
 * (a una playera le falta lo de abajo); `extra`, las que lo terminan (calzado, algo encima).
 */
export const GARMENT_PARTNERS: Readonly<Record<GarmentCategory, { base: GarmentCategory[]; extra: GarmentCategory[] }>> = {
  top: { base: ["bottom"], extra: ["footwear", "outerwear"] },
  bottom: { base: ["top"], extra: ["footwear", "outerwear"] },
  onepiece: { base: ["footwear"], extra: ["outerwear"] },
  outerwear: { base: ["top", "onepiece"], extra: ["bottom", "footwear"] },
  footwear: { base: ["bottom", "onepiece"], extra: ["top"] },
  headwear: { base: ["top", "onepiece"], extra: ["bottom"] },
  accessory: { base: ["top", "bottom", "onepiece"], extra: [] },
};

/** Las dos mitades de la calificación (5 puntos cada una) y cuánto vale cada parte. */
export const GARMENT_GROUPS = {
  versatility: { combos: 3, season: 1, easy: 1 },
  flatters: { colors: 1.5, fit: 0.75, style: 0.75, condition: 2 },
} as const;
export const GARMENT_GROUP_MAX = 5;
export type VersatilityKey = keyof typeof GARMENT_GROUPS.versatility;
export type FlattersKey = keyof typeof GARMENT_GROUPS.flatters;
export type GarmentPartKey = VersatilityKey | FlattersKey;

/** Puntos por cuántas compañeras de base tiene en el clóset: 0, 1, 2, 3, 4 y 5 o más. */
const COMBO_POINTS = [0, 1.1, 1.9, 2.3, 2.7, 3] as const;
/**
 * Estado (0 a 1) según la calificación del 1 al 10 (el índice): nueva (10) 1, usada (8) 0.85 y vieja (4) 0.25.
 * Pesa más que en un outfit: una prenda gastada ya no te hace ver bien.
 */
const CONDITION_VALUES = [0, 0, 0.05, 0.15, 0.25, 0.45, 0.6, 0.75, 0.85, 0.95, 1] as const;
/** Sin estado marcado se toma como una prenda en buen estado promedio. */
const NO_CONDITION_VALUE = 0.7;
/** Corte frente a cómo te gusta que te quede: igual, vecino (uno es regular) u opuesto (ajustado contra holgado). */
const FIT_VALUES = { igual: 1, vecino: 0.75, opuesto: 0.4 } as const;
/** Estilo: coincide con alguno de los tuyos o no. */
const STYLE_VALUES = { match: 1, miss: 0.5 } as const;

/** Puntos (sobre 10) que restan aparte, además de lo que ya no suma su parte. */
export const GARMENT_ADJUSTMENTS = {
  /** Un color que evitas: por muy versátil que sea, no es para ti. */
  avoided: 1,
  /** Gastada (4/10 o menos, o "vieja"): conviene reemplazarla. */
  wornOut: 1,
} as const;

/**
 * ¿Dos prendas pueden ir en el mismo outfit según las reglas? Formalidades vecinas, no dos estampados
 * protagonistas, colores que no choquen y una temporada en común. Los accesorios no se juzgan (como en `scoreOutfit`).
 */
export function pairWorks(a: RuleEntry, b: RuleEntry): boolean {
  if (a.category === "accessory" || b.category === "accessory") return true;
  if (Math.abs(FORMALITY_RANK[a.item.formality] - FORMALITY_RANK[b.item.formality]) > 1) return false;
  if (!isQuietPattern(a.item.pattern) && !isQuietPattern(b.item.pattern)) return false;
  const seasonsA = a.item.seasons;
  const seasonsB = b.item.seasons;
  if (seasonsA.length && seasonsB.length && !seasonsA.some((season) => seasonsB.includes(season))) return false;
  const accentA = accentColor(a);
  const accentB = accentColor(b);
  if (!accentA || !accentB) return true;
  if (accentA === "multicolor" || accentB === "multicolor") return false;
  // Tono sobre tono, análogos, complementarios o tríada se valen; dos colores que chocan, no.
  return pairHarmony(accentA, accentB).value >= 0.65;
}

export type FitMatch = keyof typeof FIT_VALUES;

export type GarmentCheck = {
  /** 0 a 1. */
  score: number;
  /** Puntos (sobre 10) de cada parte; null si no aplica (entonces su valor se reparte en su mitad). */
  parts: Record<GarmentPartKey, number | null>;
  /** Cuánto puede valer cada parte en esta prenda, ya repartidas las que no aplican. */
  maxPoints: Record<GarmentPartKey, number>;
  /** Puntos de cada mitad (0 a 5). */
  versatility: number;
  flatters: number;
  /** Puntos que restan aparte (0 si no aplica). */
  adjustments: { avoided: number; wornOut: number };
  /** Prendas del clóset con las que combina según las reglas, por categoría (primero las de base). */
  partners: Array<{ category: GarmentCategory; base: boolean; ids: string[] }>;
  /** Cuántas compañeras de base tiene (las que completan un outfit). */
  baseMatches: number;
  accent: ColorFamily | null;
  favorite: boolean;
  avoided: boolean;
  /** Su color, cerca de la cara, favorece tu subtono; null si no aplica (sin subtono, lejos de la cara, negro o blanco). */
  flattering: boolean | null;
  undertone: "frio" | "calido" | null;
  /** Su corte frente a cómo te gusta que te quede; null si no se sabe uno de los dos. */
  fitMatch: FitMatch | null;
  garmentFit: GarmentFit | null;
  fitPreference: FitPreference | null;
  /** Comparte alguno de tus estilos; null si no hay estilos de un lado o del otro. */
  styleMatch: boolean | null;
  /** Los estilos de la prenda que también son tuyos. */
  sharedStyles: Style[];
  quietPattern: boolean;
  allYear: boolean;
  condition: GarmentCondition | null;
  /** La calificación del estado que contó (1 a 10): la manual o la del estado general; null si no tiene. */
  conditionScore: number | null;
  wornOut: boolean;
};

type GarmentProfile = Pick<AiProfile, "favoriteColors" | "avoidColors"> &
  Partial<Pick<AiProfile, "undertone" | "fitPreference">> & { styles?: ReadonlyArray<Style> };

/** Califica una prenda con las reglas de moda frente al resto de su clóset y el perfil de la persona. */
export function scoreGarment(target: RuleEntry, closet: ReadonlyArray<RuleEntry>, profile: GarmentProfile): GarmentCheck {
  const others = closet.filter((entry) => entry.item.id !== target.item.id);
  const { base, extra } = GARMENT_PARTNERS[target.category];
  const partners = [...base.map((category) => ({ category, base: true })), ...extra.map((category) => ({ category, base: false }))].map(
    ({ category, base: isBase }) => ({
      category,
      base: isBase,
      ids: others.filter((entry) => entry.category === category && pairWorks(target, entry)).map((entry) => entry.item.id),
    }),
  );
  const baseMatches = partners.filter((group) => group.base).reduce((sum, group) => sum + group.ids.length, 0);

  const accent = accentColor(target);
  const families = target.item.colorFamilies;
  const favorite = families.some((family) => profile.favoriteColors.includes(family));
  const avoided = families.some((family) => profile.avoidColors.includes(family));
  const quietPattern = isQuietPattern(target.item.pattern);
  const seasons = target.item.seasons;
  const allYear = seasons.length === 0 || (seasons.includes("invierno") && seasons.includes("verano"));

  // Te queda: cada parte de 0 a 1, o null si no se puede saber.
  const undertone = undertoneOf(profile.undertone);
  // Solo cerca de la cara y con un color que cuenta para el subtono (negro, blanco y mezclilla van con los dos).
  const flattering = FACE_CATEGORIES.has(target.category) ? undertoneSignal(families[0], undertone) : null;
  const colorSignals = [
    profile.favoriteColors.length ? (favorite ? 1 : PALETTE_MISS) : null,
    flattering == null ? null : flattering ? 1 : PALETTE_MISS,
  ].filter((signal): signal is number => signal != null);
  const colorsValue = avoided ? 0 : colorSignals.length ? colorSignals.reduce((sum, value) => sum + value, 0) / colorSignals.length : null;

  const fit = target.item.fit;
  const preference = profile.fitPreference;
  const fitMatch: FitMatch | null =
    fit && preference ? (fit === preference ? "igual" : fit === "regular" || preference === "regular" ? "vecino" : "opuesto") : null;

  const styles = profile.styles ?? [];
  const sharedStyles = target.item.styles.filter((style) => styles.includes(style));
  const styleMatch = styles.length && target.item.styles.length ? sharedStyles.length > 0 : null;

  const condition = target.item.condition;
  const conditionScore = conditionScoreOf(target.item);
  const wornOut = isWornOut(target.item);

  const flattersValues: Record<FlattersKey, number | null> = {
    colors: colorsValue,
    fit: fitMatch == null ? null : FIT_VALUES[fitMatch],
    style: styleMatch == null ? null : styleMatch ? STYLE_VALUES.match : STYLE_VALUES.miss,
    condition: conditionScore == null ? NO_CONDITION_VALUE : CONDITION_VALUES[conditionScore],
  };
  const flattersKeys = Object.keys(GARMENT_GROUPS.flatters) as FlattersKey[];
  const activeWeight = flattersKeys.reduce((sum, key) => sum + (flattersValues[key] == null ? 0 : GARMENT_GROUPS.flatters[key]), 0);
  const flattersMax = Object.fromEntries(
    flattersKeys.map((key) => [key, flattersValues[key] == null ? 0 : (GARMENT_GROUP_MAX * GARMENT_GROUPS.flatters[key]) / activeWeight]),
  ) as Record<FlattersKey, number>;

  const parts: Record<GarmentPartKey, number | null> = {
    combos: COMBO_POINTS[Math.min(baseMatches, COMBO_POINTS.length - 1)],
    season: allYear ? 1 : 0.6,
    easy: (accent == null ? 0.5 : accent === "multicolor" ? 0.2 : 0.35) + (quietPattern ? 0.5 : 0.25),
    colors: flattersValues.colors == null ? null : flattersMax.colors * flattersValues.colors,
    fit: flattersValues.fit == null ? null : flattersMax.fit * flattersValues.fit,
    style: flattersValues.style == null ? null : flattersMax.style * flattersValues.style,
    condition: flattersMax.condition * (flattersValues.condition ?? NO_CONDITION_VALUE),
  };
  const maxPoints: Record<GarmentPartKey, number> = { ...GARMENT_GROUPS.versatility, ...flattersMax };
  const sumOf = (keys: ReadonlyArray<GarmentPartKey>) => keys.reduce((sum, key) => sum + (parts[key] ?? 0), 0);
  const versatility = sumOf(Object.keys(GARMENT_GROUPS.versatility) as VersatilityKey[]);
  const flatters = sumOf(flattersKeys);
  const adjustments = { avoided: avoided ? GARMENT_ADJUSTMENTS.avoided : 0, wornOut: wornOut ? GARMENT_ADJUSTMENTS.wornOut : 0 };
  const total = versatility + flatters - adjustments.avoided - adjustments.wornOut;

  return {
    score: Math.max(0, Math.min(1, total / 10)),
    parts,
    maxPoints,
    versatility,
    flatters,
    adjustments,
    partners,
    baseMatches,
    accent,
    favorite,
    avoided,
    flattering,
    undertone,
    fitMatch,
    garmentFit: fit,
    fitPreference: preference ?? null,
    styleMatch,
    sharedStyles,
    quietPattern,
    allYear,
    condition,
    conditionScore,
    wornOut,
  };
}
