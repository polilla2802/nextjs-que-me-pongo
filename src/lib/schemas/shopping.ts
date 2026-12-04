import { z } from "zod";
import { DATE_KEY_PATTERN } from "@/lib/dates";
import { aiCatalogItemSchema, aiProfileSchema, MAX_CATALOG_SIZE } from "./api";
import { timestampToDate } from "./common";
import {
  COLOR_FAMILIES,
  FORMALITIES,
  GARMENT_TYPE_KEYS,
  GARMENT_TYPES,
  LETTER_SIZES,
  type ColorFamily,
  type Formality,
  type GarmentCategory,
  type GarmentType,
} from "./enums";

/** Compras sugeridas en SHEIN: lo que le falta al clóset, con talla, precio estimado y el link para buscarlo. */

// ── Prioridad ───────────────────────────────────────────────────────────────

export const SHOPPING_PRIORITIES = ["alta", "media", "baja"] as const;
export type ShoppingPriority = (typeof SHOPPING_PRIORITIES)[number];
export const SHOPPING_PRIORITY_LABELS: Readonly<Record<ShoppingPriority, string>> = {
  alta: "Te hace falta",
  media: "Suma mucho",
  baja: "Un gusto",
};

/** Cuántas prendas trae una lista como máximo. */
export const MAX_SHOPPING_SUGGESTIONS = 8;
/** Cuántas prendas del clóset se muestran, como máximo, con las que combina cada sugerencia. */
export const MAX_PAIRS_WITH = 4;

// ── Lo que Claude devuelve (salida estructurada) ────────────────────────────

/**
 * Las prendas del clóset van por su id corto del catálogo ("p12"); el servidor valida y traduce.
 * Sin límites numéricos en el esquema: el servidor recorta y ajusta después.
 */
export const aiShoppingSchema = z.object({
  summary: z.string().describe("2 o 3 frases: qué le falta a su clóset para lo que busca y la idea de la lista"),
  suggestions: z
    .array(
      z.object({
        name: z.string().describe("Nombre concreto de la prenda, máximo 8 palabras (p. ej. 'Camisa oxford blanca de manga larga')"),
        type: z.enum(GARMENT_TYPE_KEYS).describe("Tipo de prenda de la lista"),
        formality: z.enum(FORMALITIES).describe("Formalidad de la prenda"),
        colorFamily: z.enum(COLOR_FAMILIES).describe("Familia de color principal"),
        colorName: z.string().describe("Nombre del color en español, corto (p. ej. 'azul marino', 'café chocolate')"),
        why: z.string().describe("1 o 2 frases: qué hueco llena y por qué le favorece; menciona prendas de su clóset por su nombre"),
        fit: z.string().describe("Cómo debe quedarle (corte, largo, si conviene una talla más), en una frase corta"),
        size: z.string().describe("Talla sugerida (p. ej. 'M', '32', '27 MX')"),
        priceMinMXN: z.number().describe("Precio mínimo estimado en SHEIN México, en pesos"),
        priceMaxMXN: z.number().describe("Precio máximo estimado en SHEIN México, en pesos"),
        searchQuery: z.string().describe("Lo que se escribe en el buscador de SHEIN: 2 a 5 palabras en español, sin sección, marca ni talla"),
        pairsWith: z.array(z.string()).describe("ids del clóset (p7) con los que combina directo, hasta 4"),
        priority: z.enum(SHOPPING_PRIORITIES),
      }),
    )
    .describe("De 4 a 8 prendas, de la más importante a la menos"),
});
export type AiShopping = z.infer<typeof aiShoppingSchema>;

// ── La lista ya validada ────────────────────────────────────────────────────

export type ShoppingSuggestion = {
  /** Id dentro de la lista ("s1", "s2"…): liga la foto del producto y el try-on. */
  id: string;
  name: string;
  type: GarmentType;
  category: GarmentCategory;
  formality: Formality;
  colorFamily: ColorFamily;
  colorName: string;
  why: string;
  fit: string;
  size: string;
  /** Rango estimado en MXN; null si la IA no dio un precio que tenga sentido. */
  priceMinMXN: number | null;
  priceMaxMXN: number | null;
  searchQuery: string;
  /** Prendas del clóset (ids reales) con las que combina. */
  pairsWith: string[];
  priority: ShoppingPriority;
};

/** Lo que devuelve /api/ai/shopping (el navegador lo guarda como lista). */
export type ShoppingResponse = {
  summary: string;
  suggestions: ShoppingSuggestion[];
  model: string;
  estimatedUSD: number | null;
};

// ── Petición ────────────────────────────────────────────────────────────────

export const shoppingSizesSchema = z.object({
  top: z.enum(LETTER_SIZES).optional(),
  bottom: z.enum(LETTER_SIZES).optional(),
  waistIn: z.number().min(22).max(60).optional(),
  shoeMx: z.number().min(15).max(35).optional(),
});
export type ShoppingSizes = z.infer<typeof shoppingSizesSchema>;

export const GOAL_MAX_LENGTH = 300;

export const shoppingRequestSchema = z.object({
  goal: z.string().trim().min(3, "Escribe qué buscas").max(GOAL_MAX_LENGTH, "Lo que buscas es demasiado largo"),
  /** Cuánto quiere gastar en toda la lista (opcional). */
  budgetMXN: z.number().int().min(50, "El presupuesto mínimo es de $50").max(100_000, "Revisa el presupuesto").nullable(),
  today: z.string().regex(DATE_KEY_PATTERN),
  profile: aiProfileSchema,
  /** Tallas del perfil, para sugerir la talla de cada prenda. */
  sizes: shoppingSizesSchema,
  /** El presupuesto máximo por prenda del perfil. */
  maxPricePerItemMXN: z.number().min(50).max(100_000).nullable(),
  /** El clóset (fichas de texto, sin fotos). Puede estar vacío: entonces se sugieren básicos. */
  catalog: z.array(aiCatalogItemSchema).max(MAX_CATALOG_SIZE, `La lista trabaja con hasta ${MAX_CATALOG_SIZE} prendas`),
});
export type ShoppingRequest = z.infer<typeof shoppingRequestSchema>;

/** Atajos para el objetivo, como los chips de "Tendencias" de la tienda. */
export const SHOPPING_GOAL_PRESETS: ReadonlyArray<{ label: string; goal: string }> = [
  { label: "Completar mis outfits", goal: "Lo que más me falta para armar outfits completos con lo que ya tengo" },
  { label: "Básicos", goal: "Básicos que me faltan y combinan con todo mi clóset" },
  { label: "Para el frío", goal: "Ropa para el frío: capas y chamarras que combinen con lo que tengo" },
  { label: "Para el trabajo", goal: "Ropa para ir al trabajo, pulcra y cómoda" },
  { label: "Para una cita", goal: "Algo para una cita: cuidado pero relajado" },
  { label: "Renovar lo viejo", goal: "Reemplazar las prendas que tengo viejas o desgastadas" },
];

/** El objetivo que se arma con lo que le faltó a La Cabina (`/shein?buscar=…`). */
export function goalFromMissingPieces(descriptions: ReadonlyArray<string>): string {
  const pieces = descriptions.map((text) => text.trim()).filter(Boolean);
  return pieces.length ? `Me faltan: ${pieces.join(", ")}`.slice(0, GOAL_MAX_LENGTH) : "";
}

// ── Listas guardadas (users/{uid}/shoppingLists/{id}) ───────────────────────

/** Foto de un producto que la persona encontró en SHEIN (para probárselo). */
export type ProductPhoto = { path: string; url: string; thumbPath: string; thumbUrl: string; width: number; height: number };

export type ShoppingList = {
  id: string;
  goal: string;
  budgetMXN: number | null;
  summary: string;
  suggestions: ShoppingSuggestion[];
  /** Fotos de los productos que encontró, por id de sugerencia. */
  photos: Record<string, ProductPhoto>;
  model: string;
  estimatedUSD: number | null;
  createdAt: Date | null;
};

const storedPriceSchema = z.number().positive().nullable().catch(null);

const storedSuggestionSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    type: z.enum(GARMENT_TYPE_KEYS),
    formality: z.enum(FORMALITIES).catch("casual"),
    colorFamily: z.enum(COLOR_FAMILIES).catch("negro"),
    colorName: z.string().catch(""),
    why: z.string().catch(""),
    fit: z.string().catch(""),
    size: z.string().catch(""),
    priceMinMXN: storedPriceSchema,
    priceMaxMXN: storedPriceSchema,
    searchQuery: z.string().catch(""),
    pairsWith: z
      .array(z.unknown())
      .catch([])
      .transform((list) => list.filter((id): id is string => typeof id === "string").slice(0, MAX_PAIRS_WITH)),
    priority: z.enum(SHOPPING_PRIORITIES).catch("media"),
  })
  .transform((suggestion): ShoppingSuggestion => ({ ...suggestion, category: GARMENT_TYPES[suggestion.type] }));

const productPhotoSchema = z.object({
  path: z.string(),
  url: z.string(),
  thumbPath: z.string(),
  thumbUrl: z.string(),
  width: z.number().catch(0),
  height: z.number().catch(0),
});

const storedListSchema = z.object({
  goal: z.string().catch(""),
  budgetMXN: z.number().positive().nullable().catch(null),
  summary: z.string().catch(""),
  // Una sugerencia dañada no tira toda la lista.
  suggestions: z
    .array(z.unknown())
    .catch([])
    .transform((list) =>
      list.flatMap((item) => {
        const parsed = storedSuggestionSchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      }),
    ),
  photos: z
    .record(z.string(), z.unknown())
    .catch({})
    .transform((map) => {
      const photos: Record<string, ProductPhoto> = {};
      for (const [id, value] of Object.entries(map)) {
        const parsed = productPhotoSchema.safeParse(value);
        if (parsed.success) photos[id] = parsed.data;
      }
      return photos;
    }),
  model: z.string().catch(""),
  estimatedUSD: z.number().nullable().catch(null),
  createdAt: timestampToDate,
});

export function parseShoppingList(id: string, data: unknown): ShoppingList | null {
  const result = storedListSchema.safeParse(data);
  return result.success ? { ...result.data, id } : null;
}

/** Suma de los rangos de precio de la lista (solo las sugerencias con precio). */
export function shoppingTotal(suggestions: ReadonlyArray<Pick<ShoppingSuggestion, "priceMinMXN" | "priceMaxMXN">>): {
  min: number;
  max: number;
  priced: number;
} {
  let min = 0;
  let max = 0;
  let priced = 0;
  for (const suggestion of suggestions) {
    if (suggestion.priceMinMXN == null || suggestion.priceMaxMXN == null) continue;
    min += suggestion.priceMinMXN;
    max += suggestion.priceMaxMXN;
    priced += 1;
  }
  return { min, max, priced };
}

/** "$250–$400" o "$300" si los dos extremos son iguales. */
export function formatPriceRange(min: number, max: number, format: (amount: number) => string): string {
  return min === max ? format(min) : `${format(min)}–${format(max)}`;
}

/** Las prendas que se pueden probar con FASHN (los accesorios no se prueban). */
export function canTryOnSuggestion(suggestion: Pick<ShoppingSuggestion, "category">): boolean {
  return suggestion.category !== "accessory";
}
