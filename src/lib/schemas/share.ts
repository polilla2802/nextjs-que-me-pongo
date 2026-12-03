import { z } from "zod";
import {
  FORMALITIES,
  GARMENT_TYPE_KEYS,
  OCCASIONS,
  SEASONS,
  STYLES,
  type Formality,
  type GarmentType,
  type Occasion,
  type Season,
  type Style,
} from "./enums";
import { PATTERNS, type Garment, type GarmentColor, type Pattern } from "./garment";
import type { GarmentCombo, GarmentReviewContent, GarmentReviewData } from "./garment-review";
import { OUTFIT_SLOTS, outfitGarmentIds, outfitPieces, type OutfitReviewContent, type OutfitSlot, type SavedOutfit } from "./outfit";
import type { TryOnRecord } from "./tryon";

/**
 * Links para compartir una prenda o un outfit con un amigo: una copia pública en `shares/{id}`.
 * Cualquiera con el link puede leer ese documento (nadie puede listar la colección) y la página
 * `/compartir/[id]` lo muestra. Solo lleva lo que se ve de la prenda: nada de precio, talla, estado ni usos.
 * También va el análisis del estilista, si lo tiene al día y no se ocultó al compartir.
 */

export const SHARE_KINDS = ["garment", "outfit"] as const;
export type ShareKind = (typeof SHARE_KINDS)[number];

/** Los ids que genera Firestore: 20 letras y números. Es lo único que acepta /compartir/[id]. */
export const SHARE_ID_PATTERN = /^[A-Za-z0-9]{20}$/;

const MAX_TITLE = 80;
const MAX_TEXT = 600;
const MAX_PHOTOS = 6;
const MAX_PIECES = 12;
const HEX = /^#[0-9A-F]{6}$/i;
// Los mismos topes con los que el servidor recorta el análisis del estilista.
const MAX_VERDICT = 60;
const MAX_REVIEW_TEXT = 700;
const MAX_REVIEW_ITEM = 240;
const MAX_REVIEW_ITEMS = 6;
const MAX_COMBOS = 3;
const MAX_COMBO_TITLE = 60;

export type SharedPhoto = { url: string; thumbUrl: string; width: number; height: number };

/** Una prenda de un outfit que propuso el estilista: su nombre y su foto principal. La prenda compartida va marcada. */
export type SharedComboPiece = { name: string; photo: SharedPhoto; main: boolean };

/** Un outfit que propuso el estilista con la prenda, con la calificación de las reglas (sin IA) que se ve en la app. */
export type SharedCombo = { title: string; reason: string; rulesGrade: number; rulesOk: boolean; pieces: SharedComboPiece[] };

/** El análisis del estilista de una prenda, como se ve en la app: sin el modelo, el costo ni la huella. */
export type SharedGarmentReview = GarmentReviewContent & { combos: SharedCombo[] };

export type SharedGarment = {
  type: GarmentType;
  formality: Formality;
  seasons: Season[];
  colors: GarmentColor[];
  pattern: Pattern;
  material: string | null;
  brand: string | null;
  occasions: Occasion[];
  styles: Style[];
  description: string;
  photos: SharedPhoto[];
  /** El análisis del estilista, si está al día con la prenda y no se ocultó al compartir. */
  analysis: SharedGarmentReview | null;
  /** Se eligió no compartir el análisis: se recuerda al volver a abrir Compartir. */
  hideAnalysis: boolean;
};

export type SharedPiece = { slot: OutfitSlot | "accessory"; name: string; type: GarmentType; photo: SharedPhoto };

/** El análisis del estilista, como se ve en la app: calificación y textos, sin el modelo, el costo ni la firma. */
export type SharedReview = OutfitReviewContent;

export type SharedOutfit = {
  formality: Formality | null;
  season: Season | null;
  occasion: Occasion | null;
  pieces: SharedPiece[];
  /** La foto del probador (se ve el cuerpo de quien comparte): solo si lo eligió. */
  tryOn: SharedPhoto | null;
  /** El análisis del estilista, si está al día con sus prendas y no se ocultó al compartir. */
  analysis: SharedReview | null;
  /** Se eligió no compartir el análisis: se recuerda al volver a abrir Compartir. */
  hideAnalysis: boolean;
};

/** Lo que se guarda en shares/{id}, sin las fechas (las pone Firestore). */
export type ShareData =
  | { ownerUid: string; kind: "garment"; refId: string; title: string; garment: SharedGarment; outfit: null }
  | { ownerUid: string; kind: "outfit"; refId: string; title: string; garment: null; outfit: SharedOutfit };

/** Un link compartido, como lo muestra la página pública. */
export type Share = ShareData & { id: string; updatedAt: Date | null };

function sharedPhoto(photo: SharedPhoto): SharedPhoto {
  return { url: photo.url, thumbUrl: photo.thumbUrl, width: photo.width, height: photo.height };
}

/** Una lista de textos del análisis, con los topes del servidor. */
function reviewList(items: ReadonlyArray<string>): string[] {
  return items.slice(0, MAX_REVIEW_ITEMS).map((item) => item.slice(0, MAX_REVIEW_ITEM));
}

/** La calificación de las reglas (sin IA) de un outfit propuesto, con el clóset de ahora, como la muestra la app. */
export type ComboRating = { grade: number; ok: boolean };

export type GarmentShareOptions = {
  /** El análisis del estilista, solo si está al día con la prenda (ver `currentGarmentReview`). */
  review?: (GarmentReviewContent & Pick<GarmentReviewData, "combos">) | null;
  /** No compartir el análisis aunque lo tenga. */
  hideAnalysis?: boolean;
  /** Califica cada outfit propuesto con el clóset de ahora. Sin ella (o si da null), va la calificación del análisis. */
  rateCombo?: (combo: GarmentCombo) => ComboRating | null;
};

/**
 * Los outfits que propuso el estilista, con el nombre y la foto principal de cada prenda.
 * Como en la app, no va el que tenga una prenda que ya no existe.
 */
function sharedCombos(
  garmentId: string,
  combos: ReadonlyArray<GarmentCombo>,
  byId: ReadonlyMap<string, Garment>,
  rateCombo: GarmentShareOptions["rateCombo"],
): SharedCombo[] {
  return combos
    .flatMap((combo) => {
      const ids = outfitGarmentIds(combo.items);
      const pieces = ids.flatMap((id) => {
        const piece = byId.get(id);
        return piece ? [{ name: piece.name.slice(0, MAX_TITLE), photo: sharedPhoto(piece.photos[0]), main: id === garmentId }] : [];
      });
      if (!pieces.length || pieces.length < ids.length) return [];
      const rating = rateCombo?.(combo) ?? null;
      return [
        {
          title: combo.title.slice(0, MAX_COMBO_TITLE),
          reason: combo.reason.slice(0, MAX_REVIEW_ITEM),
          rulesGrade: rating?.grade ?? combo.rulesGrade,
          rulesOk: rating?.ok ?? true,
          pieces: pieces.slice(0, MAX_PIECES),
        },
      ];
    })
    .slice(0, MAX_COMBOS);
}

/** Copia solo lo que se ve del análisis de la prenda: nada del modelo, el costo, la huella ni la fecha. */
function sharedGarmentReview(
  garmentId: string,
  review: NonNullable<GarmentShareOptions["review"]>,
  byId: ReadonlyMap<string, Garment>,
  rateCombo: GarmentShareOptions["rateCombo"],
): SharedGarmentReview {
  return {
    grade: review.grade,
    verdict: review.verdict.slice(0, MAX_VERDICT),
    rulesGrade: review.rulesGrade,
    description: review.description.slice(0, MAX_REVIEW_TEXT),
    whyItWorks: reviewList(review.whyItWorks),
    features: reviewList(review.features),
    occasions: [...review.occasions],
    useCases: reviewList(review.useCases),
    tips: reviewList(review.tips),
    combos: sharedCombos(garmentId, review.combos, byId, rateCombo),
  };
}

/**
 * Lo que ve tu amigo de una prenda: sus fotos, su ficha y el análisis del estilista con sus outfits (puede hablar
 * de tu cuerpo o del estado de la prenda: se puede ocultar). Sin precio, talla, estado ni cuántas veces la usaste.
 */
export function garmentShareData(
  ownerUid: string,
  garment: Garment,
  byId: ReadonlyMap<string, Garment>,
  { review = null, hideAnalysis = false, rateCombo }: GarmentShareOptions = {},
): ShareData {
  return {
    ownerUid,
    kind: "garment",
    refId: garment.id,
    title: garment.name.slice(0, MAX_TITLE),
    garment: {
      type: garment.type,
      formality: garment.formality,
      seasons: garment.seasons,
      colors: garment.colors.slice(0, 6).map((color) => ({ name: color.name, hex: color.hex })),
      pattern: garment.pattern,
      material: garment.material,
      brand: garment.brand,
      occasions: garment.occasions,
      styles: garment.styles,
      description: garment.description.slice(0, MAX_TEXT),
      photos: garment.photos.slice(0, MAX_PHOTOS).map(sharedPhoto),
      analysis: review && !hideAnalysis ? sharedGarmentReview(garment.id, review, byId, rateCombo) : null,
      hideAnalysis,
    },
    outfit: null,
  };
}

/** Copia solo lo que se ve del análisis: nada del modelo, el costo, la firma ni la fecha. */
function sharedReview(review: OutfitReviewContent): SharedReview {
  return {
    grade: review.grade,
    verdict: review.verdict.slice(0, MAX_VERDICT),
    formality: review.formality,
    season: review.season,
    rulesGrade: review.rulesGrade,
    rulesOk: review.rulesOk,
    broken: reviewList(review.broken),
    description: review.description.slice(0, MAX_REVIEW_TEXT),
    whyItWorks: reviewList(review.whyItWorks),
    features: reviewList(review.features),
    occasions: [...review.occasions],
    useCases: reviewList(review.useCases),
    improvements: reviewList(review.improvements),
  };
}

export type OutfitShareOptions = {
  /** La foto del probador de sus prendas actuales: solo si se eligió compartirla. */
  tryOn?: Pick<TryOnRecord, "image"> | null;
  /** El análisis del estilista, solo si está al día con sus prendas (ver `currentReview`). */
  review?: OutfitReviewContent | null;
  /** No compartir el análisis aunque lo tenga. */
  hideAnalysis?: boolean;
};

/**
 * Lo que ve tu amigo de un outfit: sus prendas (nombre y foto principal), para qué es y el análisis del estilista
 * (puede hablar de tu cuerpo: se puede ocultar). Sin el comentario de La Cabina al armarlo ni cuántas veces lo usaste.
 * La foto del probador solo va si la eliges.
 */
export function outfitShareData(
  ownerUid: string,
  outfit: SavedOutfit,
  byId: ReadonlyMap<string, Garment>,
  { tryOn = null, review = null, hideAnalysis = false }: OutfitShareOptions = {},
): ShareData {
  const pieces = outfitPieces(outfit.items).flatMap(({ slot, id }) => {
    const garment = byId.get(id);
    return garment ? [{ slot, name: garment.name.slice(0, MAX_TITLE), type: garment.type, photo: sharedPhoto(garment.photos[0]) }] : [];
  });
  return {
    ownerUid,
    kind: "outfit",
    refId: outfit.id,
    title: outfit.title.slice(0, MAX_TITLE),
    garment: null,
    outfit: {
      formality: outfit.formality,
      season: outfit.season,
      occasion: outfit.occasion,
      pieces: pieces.slice(0, MAX_PIECES),
      tryOn: tryOn ? sharedPhoto(tryOn.image) : null,
      analysis: review && !hideAnalysis ? sharedReview(review) : null,
      hideAnalysis,
    },
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

/**
 * Lo que se eligió la última vez en un link que ya existe (el documento tal como está en Firestore): si lleva
 * la foto del probador (solo los de outfit) y si comparte el análisis. Los links de antes del análisis lo comparten.
 */
export function shareChoices(data: unknown): { withTryOn: boolean; withAnalysis: boolean } {
  const share = asRecord(data);
  const fields = asRecord(share.kind === "garment" ? share.garment : share.outfit);
  return { withTryOn: Boolean(fields.tryOn), withAnalysis: fields.hideAnalysis !== true };
}

/** La foto para la vista previa del link (WhatsApp, redes): la del probador, o la principal de la prenda o del outfit. */
export function shareCover(share: ShareData): SharedPhoto | null {
  if (share.kind === "garment") return share.garment.photos[0] ?? null;
  return share.outfit.tryOn ?? share.outfit.pieces[0]?.photo ?? null;
}

// ── Lectura en la página pública ────────────────────────────────────────────

export type PhotoCheck = {
  /** El bucket de Storage del proyecto. */
  bucket: string | undefined;
  /** Aceptar fotos del emulador de Storage (solo en desarrollo). */
  allowEmulator: boolean;
};

/**
 * ¿Es una URL de descarga de nuestro bucket y de la carpeta de quien compartió?
 * Así la página pública solo muestra fotos de su clóset, nunca imágenes de otro lado.
 */
export function isOwnerPhotoUrl(url: string, ownerUid: string, { bucket, allowEmulator }: PhotoCheck): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const official = parsed.protocol === "https:" && parsed.host === "firebasestorage.googleapis.com";
  const emulator = allowEmulator && parsed.protocol === "http:" && parsed.host === "127.0.0.1:9199";
  const prefix = `/v0/b/${bucket}/o/`;
  if (!bucket || !(official || emulator) || !parsed.pathname.startsWith(prefix)) return false;
  let objectPath: string;
  try {
    objectPath = decodeURIComponent(parsed.pathname.slice(prefix.length));
  } catch {
    return false;
  }
  return objectPath.startsWith(`users/${ownerUid}/`) && !objectPath.split("/").includes("..");
}

const text = (max: number) =>
  z
    .string()
    .catch("")
    .transform((value) => value.slice(0, max));
const optionalText = (max: number) =>
  z
    .string()
    .nullable()
    .catch(null)
    .transform((value) => (value ? value.slice(0, max) : null));

/** Lista de valores conocidos: descarta los que no lo son en vez de rechazar todo. */
function knownValues<T extends string>(values: ReadonlyArray<T>) {
  return z
    .array(z.unknown())
    .catch([])
    .transform((list) => [...new Set(list.filter((item): item is T => values.includes(item as T)))]);
}

/** Lista de objetos: descarta los que no son válidos en vez de rechazar todo. */
function validItems<T extends z.ZodType>(schema: T) {
  return z
    .array(z.unknown())
    .catch([])
    .transform((list) =>
      list.flatMap((item) => {
        const parsed = schema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      }),
    );
}

const photoSchema = z.object({
  url: z.string(),
  thumbUrl: z.string(),
  width: z.number().catch(0),
  height: z.number().catch(0),
});

/** Una lista de textos del análisis: descarta lo que no es texto y recorta cada uno. */
const reviewItems = z
  .array(z.unknown())
  .catch([])
  .transform((list) =>
    list
      .filter((item): item is string => typeof item === "string" && item.trim() !== "")
      .slice(0, MAX_REVIEW_ITEMS)
      .map((item) => item.slice(0, MAX_REVIEW_ITEM)),
  );

const comboPieceSchema = z.object({
  name: text(MAX_TITLE),
  photo: photoSchema,
  main: z.boolean().catch(false),
});

/** Un outfit que propuso el estilista: sin una calificación válida, no se muestra. */
const comboSchema = z.object({
  title: z
    .string()
    .catch("")
    .transform((value) => value.slice(0, MAX_COMBO_TITLE) || "Outfit"),
  reason: text(MAX_REVIEW_ITEM),
  rulesGrade: z.number().min(0).max(10),
  rulesOk: z.boolean().catch(true),
  pieces: validItems(comboPieceSchema),
});

/** El análisis del estilista de una prenda: sin una calificación válida, no se muestra. */
const garmentReviewSchema = z.object({
  grade: z.number().min(0).max(10),
  verdict: text(MAX_VERDICT),
  rulesGrade: z.number().min(0).max(10),
  description: text(MAX_REVIEW_TEXT),
  whyItWorks: reviewItems,
  features: reviewItems,
  occasions: knownValues(OCCASIONS),
  useCases: reviewItems,
  tips: reviewItems,
  combos: validItems(comboSchema),
});

const garmentSchema = z.object({
  type: z.enum(GARMENT_TYPE_KEYS),
  formality: z.enum(FORMALITIES).catch("casual"),
  seasons: knownValues(SEASONS),
  colors: z
    .array(z.object({ name: z.string().max(40), hex: z.string().regex(HEX) }))
    .catch([])
    .transform((list) => list.slice(0, 6)),
  pattern: z.enum(PATTERNS).catch("otro"),
  material: optionalText(80),
  brand: optionalText(80),
  occasions: knownValues(OCCASIONS),
  styles: knownValues(STYLES),
  description: text(MAX_TEXT),
  photos: z.array(photoSchema).catch([]),
  analysis: garmentReviewSchema.nullable().catch(null),
  hideAnalysis: z.boolean().catch(false),
});

const pieceSchema = z.object({
  slot: z.enum([...OUTFIT_SLOTS, "accessory"]),
  name: text(MAX_TITLE),
  type: z.enum(GARMENT_TYPE_KEYS),
  photo: photoSchema,
});

/** El análisis del estilista de un outfit: sin una calificación válida o su formalidad, no se muestra. */
const outfitReviewSchema = z.object({
  grade: z.number().min(0).max(10),
  verdict: text(MAX_VERDICT),
  formality: z.enum(FORMALITIES),
  season: z.enum(SEASONS).nullable().catch(null),
  rulesGrade: z.number().min(0).max(10),
  rulesOk: z.boolean().catch(true),
  broken: reviewItems,
  description: text(MAX_REVIEW_TEXT),
  whyItWorks: reviewItems,
  features: reviewItems,
  occasions: knownValues(OCCASIONS),
  useCases: reviewItems,
  improvements: reviewItems,
});

const outfitSchema = z.object({
  formality: z.enum(FORMALITIES).nullable().catch(null),
  season: z.enum(SEASONS).nullable().catch(null),
  occasion: z.enum(OCCASIONS).nullable().catch(null),
  pieces: validItems(pieceSchema),
  tryOn: photoSchema.nullable().catch(null),
  analysis: outfitReviewSchema.nullable().catch(null),
  hideAnalysis: z.boolean().catch(false),
});

const shareSchema = z.object({
  ownerUid: z.string().regex(/^[A-Za-z0-9]{1,128}$/),
  kind: z.enum(SHARE_KINDS),
  refId: z.string().min(1),
  title: z.string().min(1).catch("Sin nombre"),
  garment: garmentSchema.nullable().catch(null),
  outfit: outfitSchema.nullable().catch(null),
  updatedAt: z
    .unknown()
    .optional()
    .transform((value) => {
      const date = typeof value === "string" ? new Date(value) : null;
      return date && !Number.isNaN(date.getTime()) ? date : null;
    }),
});

/**
 * Valida un link leído de Firestore (lo pudo escribir cualquier cuenta). Descarta las fotos que no son del clóset
 * de quien compartió; null si no queda nada que mostrar.
 */
export function parseShare(id: string, data: unknown, photoCheck: PhotoCheck): Share | null {
  if (!SHARE_ID_PATTERN.test(id)) return null;
  const result = shareSchema.safeParse(data);
  if (!result.success) return null;
  const { ownerUid, kind, refId, garment, outfit, updatedAt } = result.data;
  const title = result.data.title.slice(0, MAX_TITLE);
  const own = (photo: SharedPhoto) => isOwnerPhotoUrl(photo.url, ownerUid, photoCheck) && isOwnerPhotoUrl(photo.thumbUrl, ownerUid, photoCheck);

  if (kind === "garment") {
    const photos = garment?.photos.filter(own).slice(0, MAX_PHOTOS) ?? [];
    if (!garment || !photos.length) return null;
    const analysis =
      garment.analysis && !garment.hideAnalysis
        ? {
            ...garment.analysis,
            // Las fotos de sus outfits también tienen que ser de su clóset.
            combos: garment.analysis.combos
              .map((combo) => ({ ...combo, pieces: combo.pieces.filter((piece) => own(piece.photo)).slice(0, MAX_PIECES) }))
              .filter((combo) => combo.pieces.length > 0)
              .slice(0, MAX_COMBOS),
          }
        : null;
    return { id, ownerUid, kind, refId, title, updatedAt, garment: { ...garment, photos, analysis }, outfit: null };
  }
  const pieces = outfit?.pieces.filter((piece) => own(piece.photo)).slice(0, MAX_PIECES) ?? [];
  if (!outfit || !pieces.length) return null;
  const tryOn = outfit.tryOn && own(outfit.tryOn) ? outfit.tryOn : null;
  const analysis = outfit.hideAnalysis ? null : outfit.analysis;
  return { id, ownerUid, kind, refId, title, updatedAt, garment: null, outfit: { ...outfit, pieces, tryOn, analysis } };
}
