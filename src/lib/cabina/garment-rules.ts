import type { AiProfile } from "@/lib/schemas/api";
import type { ColorFamily, GarmentCategory, GarmentCondition } from "@/lib/schemas/enums";
import { conditionScoreOf } from "@/lib/schemas/condition";
import { accentColor, FORMALITY_RANK, isQuietPattern, pairHarmony, type RuleEntry } from "./outfit-rules";

/**
 * Las reglas de moda de La Cabina (capa 1) aplicadas a UNA prenda: qué tanto combina con el resto del clóset
 * según las mismas reglas que se usan para los outfits, más su color, estampado, temporada y estado.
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

/** Puntos por cuántas compañeras de base tiene en el clóset: 0, 1, 2, 3, 4 y 5 o más. */
const COMBO_POINTS = [0, 1.5, 2.5, 3, 3.5, 4] as const;
/**
 * Puntos por la calificación del estado (índice = calificación del 1 al 10). Coinciden con los de antes para cada
 * estado general: nueva (10) 1.5, usada (8) 1.2 y vieja (4) 0.4.
 */
const CONDITION_POINTS = [0, 0, 0.1, 0.25, 0.4, 0.6, 0.85, 1.05, 1.2, 1.35, 1.5] as const;
/** Sin estado marcado se toma como una prenda en buen estado promedio. */
const NO_CONDITION_POINTS = 1;

/** Máximo de cada parte (suman 10). */
export const GARMENT_PART_MAX = { combos: 4, color: 2.5, pattern: 1, season: 1, condition: 1.5 } as const;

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
  // Análogos, complementarios o tríada se valen; dos colores que chocan, no.
  return pairHarmony(accentA, accentB).value >= 0.65;
}

export type GarmentCheck = {
  /** 0 a 1. */
  score: number;
  /** Puntos de cada parte sobre 10 (ver `GARMENT_PART_MAX`). */
  parts: { combos: number; color: number; pattern: number; season: number; condition: number };
  /** Prendas del clóset con las que combina según las reglas, por categoría (primero las de base). */
  partners: Array<{ category: GarmentCategory; base: boolean; ids: string[] }>;
  /** Cuántas compañeras de base tiene (las que completan un outfit). */
  baseMatches: number;
  accent: ColorFamily | null;
  favorite: boolean;
  avoided: boolean;
  quietPattern: boolean;
  allYear: boolean;
  condition: GarmentCondition | null;
  /** La calificación del estado que contó (1 a 10): la manual o la del estado general; null si no tiene. */
  conditionScore: number | null;
};

/** Califica una prenda con las reglas de moda frente al resto de su clóset y los colores de la persona. */
export function scoreGarment(
  target: RuleEntry,
  closet: ReadonlyArray<RuleEntry>,
  profile: Pick<AiProfile, "favoriteColors" | "avoidColors">,
): GarmentCheck {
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
  let color = accent == null ? 2.5 : accent === "multicolor" ? 1.5 : 2;
  if (favorite) color = Math.min(GARMENT_PART_MAX.color, color + 0.5);
  if (avoided) color = Math.max(0, color - 1.5);

  const quietPattern = isQuietPattern(target.item.pattern);
  const seasons = target.item.seasons;
  const allYear = seasons.length === 0 || (seasons.includes("invierno") && seasons.includes("verano"));
  const condition = target.item.condition;
  const conditionScore = conditionScoreOf(target.item);

  const parts = {
    combos: COMBO_POINTS[Math.min(baseMatches, COMBO_POINTS.length - 1)],
    color,
    pattern: quietPattern ? 1 : 0.5,
    season: allYear ? 1 : 0.6,
    condition: conditionScore != null ? CONDITION_POINTS[conditionScore] : NO_CONDITION_POINTS,
  };
  const total = parts.combos + parts.color + parts.pattern + parts.season + parts.condition;
  return {
    score: Math.max(0, Math.min(1, total / 10)),
    parts,
    partners,
    baseMatches,
    accent,
    favorite,
    avoided,
    quietPattern,
    allYear,
    condition,
    conditionScore,
  };
}
