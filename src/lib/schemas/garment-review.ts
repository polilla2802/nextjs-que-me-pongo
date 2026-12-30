import { z } from "zod";
import type { AiCatalogItem } from "./api";
import { textList, timestampToDate } from "./common";
import { OCCASIONS, type Occasion } from "./enums";
import { outfitItemsSchema, type OutfitItems } from "./outfit";
import { RULES_VERSION } from "./rules-version";

/**
 * Lo que Claude devuelve al analizar UNA prenda (salida estructurada). Sin límites numéricos en el esquema:
 * el servidor ajusta la calificación al rango de las reglas, valida los outfits y recorta las listas.
 */
export const aiGarmentReviewSchema = z.object({
  grade: z.number().describe("Calificación de 0 a 10 con un decimal, dentro del rango permitido por las reglas"),
  verdict: z.string().describe("Veredicto de 2 a 4 palabras, en español de México"),
  description: z.string().describe("2 o 3 frases que describen la prenda: tipo, color, corte, material, estilo y estado"),
  whyItWorks: z.array(z.string()).describe("De 2 a 4 razones de por qué le queda o le favorece, según su perfil"),
  features: z.array(z.string()).describe("De 3 a 5 características cortas de la prenda"),
  occasions: z.array(z.enum(OCCASIONS)).describe("Las ocasiones de la lista para las que sí funciona"),
  useCases: z.array(z.string()).describe("De 2 a 4 situaciones concretas en las que conviene usarla"),
  combos: z
    .array(
      z.object({
        title: z.string().describe("Nombre corto del outfit, máximo 5 palabras"),
        pieces: z.array(z.string()).describe("ids cortos (p7) de las OTRAS prendas del clóset que completan el outfit; sin la prenda analizada"),
        reason: z.string().describe("Una frase: por qué funciona"),
      }),
    )
    .describe("De 1 a 3 outfits completos con prendas de su clóset que incluyan esta prenda"),
  tips: z.array(z.string()).describe("De 1 a 3 recomendaciones para sacarle más provecho o mejorarla"),
});
export type AiGarmentReview = z.infer<typeof aiGarmentReviewSchema>;

/** Un outfit recomendado con la prenda, ya validado con las reglas de moda (incluye a la prenda). */
export type GarmentCombo = { title: string; reason: string; items: OutfitItems; rulesGrade: number };

/** El análisis ya validado, tal como lo devuelve el servidor. */
export type GarmentReviewData = Omit<AiGarmentReview, "combos"> & {
  combos: GarmentCombo[];
  /** Calificación de las reglas de moda (sin IA) para la prenda. */
  rulesGrade: number;
  /** Huella de los datos de la prenda que se analizaron: si la editas, el análisis queda viejo. */
  fingerprint: string;
  /** Con qué versión de las reglas se calificó (ver `RULES_VERSION`). */
  rulesVersion: number;
  model: string;
  estimatedUSD: number | null;
};

export type GarmentReview = GarmentReviewData & { analyzedAt: Date | null };

/** Lo que se ve de un análisis de prenda, sin sus outfits: la calificación, el veredicto y los textos. */
export type GarmentReviewContent = Pick<
  GarmentReviewData,
  "grade" | "verdict" | "rulesGrade" | "description" | "whyItWorks" | "features" | "occasions" | "useCases" | "tips"
>;

const storedComboSchema = z.object({
  title: z.string().catch("Outfit"),
  reason: z.string().catch(""),
  items: outfitItemsSchema,
  rulesGrade: z.number().catch(0),
});

export const storedGarmentReviewSchema = z.object({
  grade: z.number().catch(0),
  verdict: z.string().catch(""),
  description: z.string().catch(""),
  whyItWorks: textList,
  features: textList,
  occasions: z
    .array(z.unknown())
    .catch([])
    .transform((list) => list.filter((occasion): occasion is Occasion => OCCASIONS.includes(occasion as Occasion))),
  useCases: textList,
  combos: z
    .array(z.unknown())
    .catch([])
    .transform((list) =>
      list.flatMap((item) => {
        const combo = storedComboSchema.safeParse(item);
        return combo.success ? [combo.data] : [];
      }),
    ),
  tips: textList,
  rulesGrade: z.number().catch(0),
  fingerprint: z.string(),
  // Los análisis de antes de que existiera la versión son de las primeras reglas.
  rulesVersion: z.number().int().catch(1),
  model: z.string().catch(""),
  estimatedUSD: z.number().nullable().catch(null),
  analyzedAt: timestampToDate,
});

/** FNV-1a de 32 bits: una huella corta y estable (no es criptográfica, solo detecta cambios). */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Huella de lo que el estilista toma en cuenta de la prenda. No incluye el uso ni si es favorita:
 * marcar "La usé hoy" no deja viejo el análisis, pero cambiar su color, corte o estado sí.
 */
export function garmentFingerprint(item: AiCatalogItem): string {
  const sorted = (values: ReadonlyArray<string>) => [...values].sort();
  return fnv1a(
    JSON.stringify([
      item.name,
      item.type,
      item.formality,
      sorted(item.seasons),
      item.colors,
      sorted(item.colorFamilies),
      item.pattern,
      item.printPlacement,
      item.fit,
      item.material,
      sorted(item.occasions),
      sorted(item.styles),
      item.description,
      item.condition,
      // Solo si la tiene: así los análisis de antes de la calificación siguen vigentes.
      ...(item.conditionScore != null ? [item.conditionScore] : []),
    ]),
  );
}

/** Por qué un análisis de prenda ya no corresponde: cambió la prenda (su ficha o su estado) o las reglas. */
export type GarmentReviewMismatch = "prenda" | "reglas";

/** null si el análisis corresponde a la prenda como está ahora y a las reglas de ahora. */
export function garmentReviewMismatch(
  review: Pick<GarmentReview, "fingerprint" | "rulesVersion">,
  item: AiCatalogItem,
): GarmentReviewMismatch | null {
  if (review.fingerprint !== garmentFingerprint(item)) return "prenda";
  if (review.rulesVersion !== RULES_VERSION) return "reglas";
  return null;
}

/** ¿El análisis sigue correspondiendo a la prenda como está ahora (y a las reglas de ahora)? */
export function garmentReviewMatches(review: Pick<GarmentReview, "fingerprint" | "rulesVersion">, item: AiCatalogItem): boolean {
  return garmentReviewMismatch(review, item) == null;
}
