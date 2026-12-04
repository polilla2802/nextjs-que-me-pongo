import { z } from "zod";
import { DATE_KEY_PATTERN, localDateKey } from "@/lib/dates";
import {
  FORMALITIES,
  GARMENT_CATEGORIES,
  GARMENT_TYPE_KEYS,
  type Formality,
} from "./enums";
import { timestampToDate } from "./common";
import { PHOTO_VIEWS, PRINT_PLACEMENTS } from "./garment";
import { outfitGarmentIds, outfitItemsSchema, outfitSignature, OUTFIT_SLOTS, type OutfitItems, type OutfitSlot } from "./outfit";

/** Precio de un crédito de la API de FASHN (dólares). */
export const USD_PER_FASHN_CREDIT = 0.075;

/** Modos de generación que se ofrecen (tryon-max, 1k). */
export const TRY_ON_MODES = ["balanced", "fast"] as const;
export type TryOnMode = (typeof TRY_ON_MODES)[number];
export const TRY_ON_MODE_INFO: Readonly<Record<TryOnMode, { label: string; credits: number; hint: string }>> = {
  balanced: { label: "Mejor calidad", credits: 2, hint: "Más realista: respeta texturas, cordones y accesorios" },
  fast: { label: "Rápido", credits: 1, hint: "La mitad de créditos, con menos detalle" },
};

export function estimateTryOnCredits(mode: TryOnMode, pieces: number): number {
  return TRY_ON_MODE_INFO[mode].credits * pieces;
}

export function creditsToUSD(credits: number): number {
  return credits * USD_PER_FASHN_CREDIT;
}

/**
 * Orden en que se pone la ropa: la base, luego la capa de encima, el calzado y la cabeza.
 * Cada paso usa como foto el resultado del anterior. Los accesorios no se prueban.
 */
export const TRY_ON_ORDER: ReadonlyArray<OutfitSlot> = ["top", "bottom", "onepiece", "outerwear", "footwear", "headwear"];
/** Lugares que se prueban siempre (la base); el resto es opcional. */
export const BASE_SLOTS: ReadonlyArray<OutfitSlot> = ["top", "bottom", "onepiece"];

export function tryOnSequence(items: OutfitItems, include: ReadonlySet<OutfitSlot>): Array<{ slot: OutfitSlot; id: string }> {
  return TRY_ON_ORDER.flatMap((slot) => {
    const id = items[slot];
    return id && (BASE_SLOTS.includes(slot) || include.has(slot)) ? [{ slot, id }] : [];
  });
}

/** Data URI de una imagen (lo que manda y devuelve FASHN con return_base64). */
const IMAGE_DATA_URI = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
export const MAX_TRY_ON_IMAGE_LENGTH = 8_000_000;

export const tryOnStepRequestSchema = z.object({
  /** La foto de cuerpo completo (primer paso) o el resultado del paso anterior. */
  model: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("photo"), url: z.string().url().max(2048) }),
    z.object({
      kind: z.literal("previous"),
      image: z.string().max(MAX_TRY_ON_IMAGE_LENGTH, "La imagen anterior es demasiado grande").regex(IMAGE_DATA_URI, "Imagen inválida"),
    }),
  ]),
  /** Solo la foto principal de la prenda (la galería es para la persona, no para la IA). */
  garment: z.object({
    url: z.string().url().max(2048),
    category: z.enum(GARMENT_CATEGORIES),
    type: z.enum(GARMENT_TYPE_KEYS),
    view: z.enum(PHOTO_VIEWS),
    printPlacement: z.enum(PRINT_PLACEMENTS),
  }),
  mode: z.enum(TRY_ON_MODES),
});
export type TryOnStepRequest = z.infer<typeof tryOnStepRequestSchema>;

/** Respuesta al iniciar una prenda: el id del trabajo en FASHN y una firma para consultarlo. */
export type TryOnStartResponse = { predictionId: string; token: string; model: string };

export const tryOnStatusRequestSchema = z.object({
  predictionId: z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/, "Id inválido"),
  token: z.string().regex(/^[a-f0-9]{64}$/, "Firma inválida"),
  mode: z.enum(TRY_ON_MODES),
});
export type TryOnStatusRequest = z.infer<typeof tryOnStatusRequestSchema>;

/** Estados mientras FASHN trabaja (se consultan cada pocos segundos, sin peticiones largas). */
export const TRY_ON_WAITING_STATUSES = ["starting", "in_queue", "processing"] as const;
export type TryOnWaitingStatus = (typeof TRY_ON_WAITING_STATUSES)[number];
export const TRY_ON_STATUS_LABELS: Readonly<Record<TryOnWaitingStatus, string>> = {
  starting: "Iniciando",
  in_queue: "En la fila de FASHN",
  processing: "Vistiéndote",
};

export type TryOnStatusResponse =
  | { status: TryOnWaitingStatus }
  | { status: "completed"; image: string; creditsUsed: number }
  | { status: "failed"; message: string };

// ── Try-ons guardados (/probador) ───────────────────────────────────────────

export const TRY_ON_SOURCES = ["cabina", "outfit", "charola", "shein"] as const;
export type TryOnSource = (typeof TRY_ON_SOURCES)[number];

export type TryOnImage = { path: string; url: string; thumbPath: string; thumbUrl: string; width: number; height: number };

/** El producto de una lista de SHEIN que se probó (con la foto que subió la persona). */
export type TryOnProductRef = { listId: string; suggestionId: string; name: string };

export type TryOnRecord = {
  id: string;
  /** Outfit guardado al que pertenece la imagen (se ve en /outfits); null si es un producto de SHEIN. */
  outfitId: string | null;
  /** El producto de SHEIN que se probó; null si es un outfit. */
  product: TryOnProductRef | null;
  title: string;
  image: TryOnImage;
  items: OutfitItems;
  /** Prendas que sí se probaron, en orden. */
  garmentIds: string[];
  /** Formalidad del outfit y de la foto de cuerpo completo que se usó. */
  formality: Formality | null;
  bodyFormality: Formality | null;
  source: TryOnSource;
  model: string;
  mode: TryOnMode;
  creditsUsed: number;
  costUSD: number;
  createdAt: Date | null;
};

const storedTryOnSchema = z.object({
  outfitId: z.string().min(1).nullable().catch(null),
  product: z
    .object({ listId: z.string().min(1), suggestionId: z.string().min(1), name: z.string().catch("Producto de SHEIN") })
    .nullable()
    .catch(null),
  title: z.string().catch("Try-on"),
  image: z.object({
    path: z.string(),
    url: z.string(),
    thumbPath: z.string(),
    thumbUrl: z.string(),
    width: z.number().catch(0),
    height: z.number().catch(0),
  }),
  items: outfitItemsSchema.catch({ accessories: [] }),
  garmentIds: z
    .array(z.unknown())
    .catch([])
    .transform((list) => list.filter((id): id is string => typeof id === "string")),
  formality: z.enum(FORMALITIES).nullable().catch(null),
  bodyFormality: z.enum(FORMALITIES).nullable().catch(null),
  source: z.enum(TRY_ON_SOURCES).catch("cabina"),
  model: z.string().catch("tryon-max"),
  mode: z.enum(TRY_ON_MODES).catch("balanced"),
  creditsUsed: z.number().nonnegative().catch(0),
  costUSD: z.number().nonnegative().catch(0),
  createdAt: timestampToDate,
});

export function parseTryOn(id: string, data: unknown): TryOnRecord | null {
  const result = storedTryOnSchema.safeParse(data);
  return result.success ? { ...result.data, id } : null;
}

/** Try-ons de cada outfit guardado, del más nuevo al más viejo (los que se están guardando van primero). */
export function groupTryOnsByOutfit(records: ReadonlyArray<TryOnRecord>): Map<string, TryOnRecord[]> {
  const map = new Map<string, TryOnRecord[]>();
  for (const record of records) {
    if (!record.outfitId) continue;
    const list = map.get(record.outfitId);
    if (list) list.push(record);
    else map.set(record.outfitId, [record]);
  }
  const time = (record: TryOnRecord) => record.createdAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
  for (const list of map.values()) list.sort((a, b) => time(b) - time(a));
  return map;
}

/**
 * ¿La foto está al día con el outfit? Solo si el outfit tiene exactamente las prendas con las que se generó:
 * agregar, quitar o cambiar cualquier prenda (calzado, gorra, chamarra y accesorios incluidos) la deja desactualizada,
 * aunque esa prenda no se haya probado. La foto no se borra: se sigue viendo, marcada como desactualizada.
 * Si se deshace la edición, vuelve a estar al día.
 */
export function tryOnMatchesOutfit(record: Pick<TryOnRecord, "items" | "garmentIds">, items: OutfitItems): boolean {
  if (outfitGarmentIds(record.items).length > 0) return outfitSignature(record.items) === outfitSignature(items);
  // Un registro sin las prendas del outfit (no debería haberlos): se juzga por las que se probaron.
  const current = new Set(outfitGarmentIds(items));
  if (record.garmentIds.length === 0 || record.garmentIds.some((id) => !current.has(id))) return false;
  return BASE_SLOTS.every((slot) => {
    const id = items[slot];
    return !id || record.garmentIds.includes(id);
  });
}

/** Créditos y dólares gastados en try-ons del mes de `today` (AAAA-MM-DD). */
export function monthlySpend(records: ReadonlyArray<Pick<TryOnRecord, "creditsUsed" | "costUSD" | "createdAt">>, today: string) {
  const month = DATE_KEY_PATTERN.test(today) ? today.slice(0, 7) : "";
  let credits = 0;
  let usd = 0;
  let count = 0;
  for (const record of records) {
    if (!record.createdAt || localDateKey(record.createdAt).slice(0, 7) !== month) continue;
    credits += record.creditsUsed;
    usd += record.costUSD;
    count += 1;
  }
  return { credits, usd, count };
}

/** Slots del outfit que existen y se pueden probar, para elegir cuáles incluir. */
export function optionalTryOnSlots(items: OutfitItems): OutfitSlot[] {
  return OUTFIT_SLOTS.filter((slot) => items[slot] && !BASE_SLOTS.includes(slot));
}
