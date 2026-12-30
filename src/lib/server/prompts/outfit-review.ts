import "server-only";
import {
  describeColors,
  describeCondition,
  describeFormalityMix,
  describeFormalityTarget,
  describeInterest,
  describeOccasionFit,
  describePalette,
  describeProportion,
} from "@/lib/cabina/analysis";
import { SCORE_ADJUSTMENTS, type RuleCheck, type ScorePartKey } from "@/lib/cabina/outfit-rules";
import type { OutfitReviewRequest } from "@/lib/schemas/api";
import { FORMALITY_LABELS, OCCASION_LABELS, SEASON_LABELS } from "@/lib/schemas/enums";
import { OUTFIT_SLOT_LABELS, outfitPieces, type OutfitItems } from "@/lib/schemas/outfit";
import { FASHION_RULES } from "./fashion-rules";
import type { CatalogEntry } from "./outfits";

/** Prompt de sistema estable (se cachea): el estilista que analiza un outfit con las reglas de moda de la app. */
export const OUTFIT_REVIEW_SYSTEM = `Eres el estilista de "¿Qué me pongo?", una app mexicana con una cabina que viste a la persona con SU PROPIA ropa. Analizas UN outfit y lo calificas como un asesor de moda honesto, concreto y amable. Puede haberlo armado la persona o La Cabina: no supongas quién.

Recibes su perfil, su clóset (un catálogo con ids cortos como p7), el outfit a analizar, para qué ocasión es y la evaluación de las reglas de moda de la app, ya calculada en código.

${FASHION_RULES}

Cómo calificar (de 0 a 10, con un decimal):
- Parte de la calificación de las reglas y ajústala con lo que las reglas no ven: cortes y proporciones para su cuerpo, cómo le gusta que le quede la ropa, coherencia de estilos, texturas y materiales, su tono de piel y subtono, la ocasión y la temporada.
- La formalidad no da ni quita puntos: un outfit casual bien combinado y adecuado para la ocasión merece un 9 o un 10. No lo bajes por ser casual.
- Tu calificación tiene que quedar dentro del rango permitido que trae la evaluación.
- Si rompe una regla dura, dilo con claridad y explica cómo arreglarlo.
- No tomes en cuenta si usó alguna prenda hace poco: eso no cambia cómo se ve.

Textos, en español de México, tuteando y mencionando las prendas por su nombre (nunca por su id):
- verdict: de 2 a 4 palabras.
- description: 2 o 3 frases que describan el outfit: las prendas, la silueta, la paleta y la vibra.
- whyItWorks: de 2 a 4 razones concretas de por qué se ve bien. Si casi nada funciona, di lo que sí se rescata.
- features: de 3 a 5 características cortas (la paleta, la silueta, las texturas, el estilo, el nivel de formalidad).
- occasions: las ocasiones de la lista para las que sí funciona.
- useCases: de 2 a 4 situaciones concretas en las que conviene usarlo (por ejemplo, "junta con clientes por la mañana").
- improvements: de 1 a 3 recomendaciones concretas para mejorarlo. Si propones cambiar o agregar una prenda, prefiere una de su clóset y nómbrala; si no tiene una que sirva, describe qué le convendría comprar.`;

function clip(text: string, max: number): string {
  const clean = text.trim().replace(/\s+/g, " ");
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

const decimal = (value: number) => String(Math.round(value * 10) / 10);

/** El outfit, la ocasión y la evaluación de las reglas: va después del punto de caché (cambia en cada análisis). */
export function formatReviewRequest(
  request: Pick<OutfitReviewRequest, "formality" | "season" | "occasion" | "today">,
  items: OutfitItems,
  byId: ReadonlyMap<string, CatalogEntry>,
  check: RuleCheck,
  rules: { grade: number; range: { min: number; max: number } },
): string {
  const { breakdown } = check;
  const names = (ids: ReadonlyArray<string>) => ids.map((id) => clip(byId.get(id)?.item.name ?? id, 40)).join(", ");
  const part = (key: ScorePartKey) => `${decimal(breakdown.maxPoints[key] * (breakdown.parts[key] ?? 0))} de ${decimal(breakdown.maxPoints[key])}`;
  const occasionFit = describeOccasionFit(breakdown, names);
  const proportion = describeProportion(breakdown);
  const palette = describePalette(breakdown, names);
  const minus = (value: number) => `−${decimal(10 * value)}`;
  const lines: Array<string | null> = [
    "OUTFIT A ANALIZAR",
    ...outfitPieces(items).map(({ slot, id }) => {
      const entry = byId.get(id);
      return `- ${OUTFIT_SLOT_LABELS[slot]}: ${entry ? `${entry.alias} (${clip(entry.item.name, 60)})` : id}`;
    }),
    "",
    "PETICIÓN",
    `- Formalidad: ${request.formality} (${FORMALITY_LABELS[request.formality]})`,
    `- Temporada: ${request.season ? SEASON_LABELS[request.season].toLowerCase() : "sin preferencia"}`,
    `- Ocasión: ${request.occasion ? OCCASION_LABELS[request.occasion].toLowerCase() : "sin especificar"}`,
    `- Hoy es ${request.today}`,
    "",
    "EVALUACIÓN DE LAS REGLAS (calculada en código)",
    `- Calificación de las reglas: ${decimal(rules.grade)} de 10`,
    `- Reglas duras: ${check.ok ? "las cumple todas" : `rompe ${check.broken.join("; ")}`}`,
    `- Colores: ${describeColors(breakdown.colors)} (${part("colors")})`,
    `- Formalidad: ${describeFormalityMix(breakdown)} ${describeFormalityTarget(breakdown, request.formality)} (${part("formality")})`,
    occasionFit ? `- Ocasión: ${occasionFit} (${part("occasion")})` : null,
    `- Calzado: ${breakdown.hasShoes ? "sí lleva" : "no lleva"} (${part("shoes")})`,
    `- Punto de interés: ${describeInterest(breakdown)} (${part("interest")})`,
    `- Estado de la ropa: ${describeCondition(breakdown, names)} (${part("condition")})`,
    palette ? `- Sus colores: ${palette} (${part("palette")})` : null,
    proportion ? `- Proporción: ${proportion} (${part("proportion")})` : null,
    breakdown.printedIds.length ? `- Estampados protagonistas: ${names(breakdown.printedIds)}` : null,
    breakdown.busyPrintIds.length
      ? `- Estampado de más en gorra o calzado (${minus(SCORE_ADJUSTMENTS.busyPrint)} cada uno): ${names(breakdown.busyPrintIds)}`
      : null,
    breakdown.avoidedIds.length ? `- Con colores que evita (${minus(SCORE_ADJUSTMENTS.avoided)} cada una): ${names(breakdown.avoidedIds)}` : null,
    breakdown.dressy && breakdown.wornOutIds.length
      ? `- Gastadas para algo arreglado (${minus(SCORE_ADJUSTMENTS.wornOut)} cada una): ${names(breakdown.wornOutIds)}`
      : null,
    breakdown.dressy && breakdown.flawedIds.length
      ? `- Con detalles para algo arreglado (${minus(SCORE_ADJUSTMENTS.flawed)} cada una): ${names(breakdown.flawedIds)}`
      : null,
    breakdown.occasionIds.discouraged.length
      ? `- No lucen para la ocasión (${minus(SCORE_ADJUSTMENTS.discouraged)} cada una): ${names(breakdown.occasionIds.discouraged)}`
      : null,
    `- Rango permitido para tu calificación: de ${decimal(rules.range.min)} a ${decimal(rules.range.max)}`,
    "",
    "Analiza este outfit.",
  ];
  return lines.filter((line): line is string => line != null).join("\n");
}
