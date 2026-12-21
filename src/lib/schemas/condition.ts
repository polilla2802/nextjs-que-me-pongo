import { GARMENT_CONDITION_INFO, type GarmentCondition } from "./enums";

/**
 * Estado de una prenda: el estado general (nueva, usada o vieja) y, si la persona quiere afinarlo, una calificación
 * del 1 al 10 que pone a mano. Si tiene calificación, esa manda; si no, sale del estado general. Lo usan la ficha, las
 * reglas de moda (prendas y outfits), el estilista y la depuración, para que todos midan igual.
 */

export const CONDITION_SCORE_MIN = 1;
export const CONDITION_SCORE_MAX = 10;
export const CONDITION_SCORES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

/** De aquí para abajo la prenda cuenta como gastada (igual que "vieja"). */
export const WORN_OUT_SCORE = 4;
/** De aquí para abajo (y arriba de gastada) tiene detalles que se notan. */
export const FLAWED_SCORE = 6;

/** La calificación que equivale a cada estado general, cuando no hay una manual. */
export const CONDITION_DEFAULT_SCORE: Readonly<Record<GarmentCondition, number>> = { nueva: 10, usada: 8, vieja: 4 };

type ConditionFields = { condition: GarmentCondition | null; conditionScore: number | null };

/** La calificación del estado que cuenta (1 a 10): la manual o la del estado general; null si no hay ninguna. */
export function conditionScoreOf(item: ConditionFields): number | null {
  if (item.conditionScore != null) return item.conditionScore;
  return item.condition ? CONDITION_DEFAULT_SCORE[item.condition] : null;
}

/** ¿Está gastada? (4 o menos; una prenda "vieja" sin calificación cuenta como gastada). */
export function isWornOut(item: ConditionFields): boolean {
  const score = conditionScoreOf(item);
  return score != null && score <= WORN_OUT_SCORE;
}

/** ¿Tiene detalles que se notan, sin llegar a gastada? (5 o 6). */
export function isFlawed(item: ConditionFields): boolean {
  const score = conditionScoreOf(item);
  return score != null && score > WORN_OUT_SCORE && score <= FLAWED_SCORE;
}

/** Qué significa cada calificación, en dos o tres palabras. */
export function describeConditionScore(score: number): string {
  if (score >= 9) return "Impecable";
  if (score >= 7) return "Buen estado";
  if (score >= 5) return "Con detalles";
  if (score >= 3) return "Gastada";
  return "Muy gastada";
}

/** "Usada · 7/10 (buen estado)", "8/10 (buen estado)", "Vieja"; null si no tiene estado. */
export function formatCondition(item: ConditionFields): string | null {
  const label = item.condition ? GARMENT_CONDITION_INFO[item.condition].label : null;
  if (item.conditionScore == null) return label;
  const score = `${item.conditionScore}/10 (${describeConditionScore(item.conditionScore).toLowerCase()})`;
  return label ? `${label} · ${score}` : score;
}
