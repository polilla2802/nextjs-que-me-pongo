import { z } from "zod";
import { DATE_KEY_PATTERN, formatDayMonth } from "@/lib/dates";
import type { GarmentCategory } from "./enums";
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

export type SavedOutfit = {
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
});

export function parseSavedOutfit(id: string, data: unknown): SavedOutfit | null {
  const result = savedOutfitSchema.safeParse(data);
  return result.success ? { ...result.data, id } : null;
}

export const outfitTitleSchema = z.string().trim().max(60, "Máximo 60 caracteres");

export function defaultOutfitTitle(today: string): string {
  return today ? `Outfit del ${formatDayMonth(today)}` : "Mi outfit";
}
