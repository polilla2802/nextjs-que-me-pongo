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
import { OUTFIT_SLOTS, outfitPieces, type OutfitSlot, type SavedOutfit } from "./outfit";
import type { TryOnRecord } from "./tryon";

/**
 * Links para compartir una prenda o un outfit con un amigo: una copia pública en `shares/{id}`.
 * Cualquiera con el link puede leer ese documento (nadie puede listar la colección) y la página
 * `/compartir/[id]` lo muestra. Solo lleva lo que se ve de la prenda: nada de precio, talla, estado ni usos.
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

export type SharedPhoto = { url: string; thumbUrl: string; width: number; height: number };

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
};

export type SharedPiece = { slot: OutfitSlot | "accessory"; name: string; type: GarmentType; photo: SharedPhoto };

export type SharedOutfit = {
  formality: Formality | null;
  season: Season | null;
  occasion: Occasion | null;
  pieces: SharedPiece[];
  /** La foto del probador (se ve el cuerpo de quien comparte): solo si lo eligió. */
  tryOn: SharedPhoto | null;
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

/** Lo que ve tu amigo de una prenda: sus fotos y su ficha. Sin precio, talla, estado ni cuántas veces la usaste. */
export function garmentShareData(ownerUid: string, garment: Garment): ShareData {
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
    },
    outfit: null,
  };
}

/**
 * Lo que ve tu amigo de un outfit: sus prendas (nombre y foto principal) y para qué es.
 * Sin el comentario de La Cabina ni el del estilista (pueden hablar de tu cuerpo). La foto del probador solo va si la eliges.
 */
export function outfitShareData(
  ownerUid: string,
  outfit: SavedOutfit,
  byId: ReadonlyMap<string, Garment>,
  tryOn: Pick<TryOnRecord, "image"> | null,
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
    },
  };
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

const photoSchema = z.object({
  url: z.string(),
  thumbUrl: z.string(),
  width: z.number().catch(0),
  height: z.number().catch(0),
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
});

const pieceSchema = z.object({
  slot: z.enum([...OUTFIT_SLOTS, "accessory"]),
  name: text(MAX_TITLE),
  type: z.enum(GARMENT_TYPE_KEYS),
  photo: photoSchema,
});

const outfitSchema = z.object({
  formality: z.enum(FORMALITIES).nullable().catch(null),
  season: z.enum(SEASONS).nullable().catch(null),
  occasion: z.enum(OCCASIONS).nullable().catch(null),
  pieces: z
    .array(z.unknown())
    .catch([])
    .transform((list) =>
      list.flatMap((item) => {
        const piece = pieceSchema.safeParse(item);
        return piece.success ? [piece.data] : [];
      }),
    ),
  tryOn: photoSchema.nullable().catch(null),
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
    return { id, ownerUid, kind, refId, title, updatedAt, garment: { ...garment, photos }, outfit: null };
  }
  const pieces = outfit?.pieces.filter((piece) => own(piece.photo)).slice(0, MAX_PIECES) ?? [];
  if (!outfit || !pieces.length) return null;
  const tryOn = outfit.tryOn && own(outfit.tryOn) ? outfit.tryOn : null;
  return { id, ownerUid, kind, refId, title, updatedAt, garment: null, outfit: { ...outfit, pieces, tryOn } };
}
