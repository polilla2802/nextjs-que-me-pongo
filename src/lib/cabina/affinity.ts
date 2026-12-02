import { rankBySimilarity } from "@/lib/embeddings";
import {
  FORMALITY_LABELS,
  OCCASION_LABELS,
  SEASON_LABELS,
  type Formality,
  type GarmentCategory,
  type Occasion,
  type Season,
} from "@/lib/schemas/enums";

/** Cuántas prendas afines se sugieren a Sonnet por categoría. */
export const AFFINE_PER_CATEGORY = 4;

/**
 * Las prendas más afines a una búsqueda según su huella de estilo: las primeras N de cada categoría,
 * en orden de afinidad. Las que aún no tienen huella no entran.
 */
export function affineIdsByCategory(
  query: Float32Array,
  garments: ReadonlyArray<{ id: string; category: GarmentCategory }>,
  vectors: ReadonlyMap<string, Float32Array>,
  perCategory = AFFINE_PER_CATEGORY,
): string[] {
  const picked = new Map<GarmentCategory, string[]>();
  for (const { item } of rankBySimilarity(query, garments, (garment) => vectors.get(garment.id))) {
    const list = picked.get(item.category) ?? [];
    if (list.length >= perCategory) continue;
    list.push(item.id);
    picked.set(item.category, list);
  }
  return [...picked.values()].flat();
}

/** Lo que se pidió en La Cabina como búsqueda de moda en español (el servidor la traduce al inglés). */
export function describeCabinaSearch(
  request: { formality: Formality; season: Season | null; occasion: Occasion | null },
  notes: string,
): string {
  const parts = [
    `Outfit ${FORMALITY_LABELS[request.formality].toLowerCase()}`,
    request.occasion ? `para ${OCCASION_LABELS[request.occasion].toLowerCase()}` : null,
    request.season ? `de ${SEASON_LABELS[request.season].toLowerCase()}` : null,
  ].filter(Boolean);
  const extra = notes.trim().replace(/\s+/g, " ").slice(0, 120);
  return extra ? `${parts.join(" ")}. ${extra}` : parts.join(" ");
}
