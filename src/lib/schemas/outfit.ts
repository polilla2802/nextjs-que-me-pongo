import { z } from "zod";
import { DATE_KEY_PATTERN, formatDayMonth } from "@/lib/dates";
import {
  FORMALITIES,
  GARMENT_CATEGORIES,
  OCCASIONS,
  SEASONS,
  type Formality,
  type GarmentCategory,
  type Occasion,
  type Season,
} from "./enums";
import { timestampToDate } from "./garment";

/** Lugares del outfit, en el orden en que se muestran (de la cabeza a los pies). */
export const OUTFIT_SLOTS = ["headwear", "outerwear", "top", "onepiece", "bottom", "footwear"] as const;
export type OutfitSlot = (typeof OUTFIT_SLOTS)[number];
export const OUTFIT_SLOT_LABELS: Readonly<Record<OutfitSlot | "accessory", string>> = {
  headwear: "Cabeza",
  outerwear: "Encima",
  top: "Arriba",
  onepiece: "Una pieza",
  bottom: "Abajo",
  footwear: "Calzado",
  accessory: "Accesorio",
};
export const MAX_ACCESSORIES = 3;

/** Ids de prendas por lugar; los accesorios pueden ser varios. */
export type OutfitItems = { [K in OutfitSlot]?: string } & { accessories: string[] };

export const EMPTY_OUTFIT: OutfitItems = { accessories: [] };

type Placeable = { id: string; category: GarmentCategory };

/**
 * Pone una prenda en su lugar y reemplaza la que hubiera ahí.
 * Una pieza (vestido, overol) sustituye a arriba + abajo, y viceversa.
 */
export function placeInOutfit(items: OutfitItems, garment: Placeable): OutfitItems {
  const base = removeFromOutfit(items, garment.id);
  if (garment.category === "accessory") {
    return { ...base, accessories: [...base.accessories, garment.id].slice(-MAX_ACCESSORIES) };
  }
  const next: OutfitItems = { ...base, [garment.category]: garment.id };
  if (garment.category === "onepiece") {
    delete next.top;
    delete next.bottom;
  }
  if (garment.category === "top" || garment.category === "bottom") delete next.onepiece;
  return next;
}

export function removeFromOutfit(items: OutfitItems, id: string): OutfitItems {
  const next: OutfitItems = { accessories: items.accessories.filter((item) => item !== id) };
  for (const slot of OUTFIT_SLOTS) {
    const current = items[slot];
    if (current && current !== id) next[slot] = current;
  }
  return next;
}

/** Ids en orden de la cabeza a los pies, con los accesorios al final. */
export function outfitGarmentIds(items: OutfitItems): string[] {
  const ids: string[] = [];
  for (const slot of OUTFIT_SLOTS) {
    const id = items[slot];
    if (id) ids.push(id);
  }
  return [...ids, ...items.accessories];
}

/** Prendas con su lugar, de la cabeza a los pies y los accesorios al final. */
export function outfitPieces(items: OutfitItems): Array<{ slot: OutfitSlot | "accessory"; id: string }> {
  const pieces: Array<{ slot: OutfitSlot | "accessory"; id: string }> = [];
  for (const slot of OUTFIT_SLOTS) {
    const id = items[slot];
    if (id) pieces.push({ slot, id });
  }
  return [...pieces, ...items.accessories.map((id) => ({ slot: "accessory" as const, id }))];
}

export function outfitContains(items: OutfitItems, id: string): boolean {
  return outfitGarmentIds(items).includes(id);
}

/** Quita las prendas que ya no existen (borradas o archivadas). */
export function pruneOutfit(items: OutfitItems, exists: (id: string) => boolean): OutfitItems {
  return outfitGarmentIds(items).reduce((next, id) => (exists(id) ? next : removeFromOutfit(next, id)), items);
}

export const outfitItemsSchema = z
  .object({
    headwear: z.string().optional().catch(undefined),
    outerwear: z.string().optional().catch(undefined),
    top: z.string().optional().catch(undefined),
    onepiece: z.string().optional().catch(undefined),
    bottom: z.string().optional().catch(undefined),
    footwear: z.string().optional().catch(undefined),
    accessories: z.array(z.string()).catch([]),
  })
  .transform((items): OutfitItems => {
    const clean: OutfitItems = { accessories: [...new Set(items.accessories)].slice(0, MAX_ACCESSORIES) };
    for (const slot of OUTFIT_SLOTS) if (items[slot]) clean[slot] = items[slot];
    return clean;
  });

export function parseOutfitItems(data: unknown): OutfitItems {
  const result = outfitItemsSchema.safeParse(data);
  return result.success ? result.data : EMPTY_OUTFIT;
}

// ── Outfits guardados ───────────────────────────────────────────────────────

export const OUTFIT_SOURCES = ["manual", "cabina"] as const;
export type OutfitSource = (typeof OUTFIT_SOURCES)[number];

/** Lo que La Cabina guarda junto con el outfit (para qué se pidió y por qué funciona). */
export type CabinaDetails = {
  formality: Formality | null;
  season: Season | null;
  occasion: Occasion | null;
  explanation: string;
  tips: string[];
};

export type SavedOutfit = CabinaDetails & {
  id: string;
  title: string;
  items: OutfitItems;
  source: OutfitSource;
  favorite: boolean;
  /** Días en que se usó (AAAA-MM-DD), ordenados. */
  wornDates: string[];
  createdAt: Date | null;
};

const savedOutfitSchema = z.object({
  title: z.string().min(1).catch("Outfit"),
  items: outfitItemsSchema,
  source: z.enum(OUTFIT_SOURCES).catch("manual"),
  favorite: z.boolean().catch(false),
  wornDates: z
    .array(z.unknown())
    .catch([])
    .transform((list) =>
      [...new Set(list.filter((day): day is string => typeof day === "string" && DATE_KEY_PATTERN.test(day)))].sort(),
    ),
  createdAt: timestampToDate,
  formality: z.enum(FORMALITIES).nullable().catch(null),
  season: z.enum(SEASONS).nullable().catch(null),
  occasion: z.enum(OCCASIONS).nullable().catch(null),
  explanation: z.string().catch(""),
  tips: z
    .array(z.unknown())
    .catch([])
    .transform((list) => list.filter((tip): tip is string => typeof tip === "string").slice(0, 3)),
});

export function parseSavedOutfit(id: string, data: unknown): SavedOutfit | null {
  const result = savedOutfitSchema.safeParse(data);
  return result.success ? { ...result.data, id } : null;
}

export const outfitTitleSchema = z.string().trim().max(60, "Máximo 60 caracteres");

export function defaultOutfitTitle(today: string): string {
  return today ? `Outfit del ${formatDayMonth(today)}` : "Mi outfit";
}

// ── La Cabina: outfits sugeridos por la IA ──────────────────────────────────

/**
 * Lo que Claude devuelve al armar outfits (salida estructurada).
 * Las prendas van por su id corto del catálogo ("p12"); el servidor valida y traduce.
 * Sin límites numéricos en el esquema: el servidor recorta después.
 */
export const aiOutfitsSchema = z.object({
  outfits: z
    .array(
      z.object({
        title: z.string().describe("Nombre corto y con gracia, en español de México (máximo 5 palabras)"),
        headwear: z.string().nullable().describe("id de la gorra o sombrero, o null"),
        outerwear: z.string().nullable().describe("id de la chamarra, saco o abrigo, o null"),
        top: z.string().nullable().describe("id de la prenda de arriba, o null si va una pieza"),
        onepiece: z.string().nullable().describe("id del vestido u overol, o null"),
        bottom: z.string().nullable().describe("id de la prenda de abajo, o null si va una pieza"),
        footwear: z.string().nullable().describe("id del calzado, o null si no hay"),
        accessories: z.array(z.string()).describe("ids de accesorios, de 0 a 3"),
        explanation: z.string().describe("2 o 3 frases: por qué funciona para la ocasión, el cuerpo y los colores de la persona"),
        tips: z.array(z.string()).describe("De 1 a 3 consejos cortos y prácticos para llevarlo"),
      }),
    )
    .describe("De 1 a 3 outfits distintos entre sí"),
  missingPieces: z
    .array(
      z.object({
        category: z.enum(GARMENT_CATEGORIES),
        description: z.string().describe("Qué prenda conviene comprar, en pocas palabras (p. ej. 'Zapatos de vestir cafés')"),
      }),
    )
    .describe("Hasta 3 prendas que le faltan al clóset para esta ocasión; vacío si no falta nada"),
  note: z.string().nullable().describe("Aviso breve para la persona si algo no se pudo cumplir; null si no hace falta"),
});
export type AiOutfits = z.infer<typeof aiOutfitsSchema>;

export type MissingPiece = { category: GarmentCategory; description: string };

/** Un outfit ya validado, listo para mostrar en La Cabina. */
export type SuggestedOutfit = { title: string; items: OutfitItems; explanation: string; tips: string[] };

/** Firma para comparar outfits sin importar el orden de las prendas. */
export function outfitSignature(items: OutfitItems): string {
  return [...outfitGarmentIds(items)].sort().join(",");
}
