import { z } from "zod";
import { DATE_KEY_PATTERN } from "@/lib/dates";
import {
  BODY_SHAPES,
  BUILDS,
  CLOTHING_LINES,
  COLOR_FAMILIES,
  FIT_PREFERENCES,
  FORMALITIES,
  GARMENT_CONDITIONS,
  GARMENT_TYPE_KEYS,
  OCCASIONS,
  SEASONS,
  SKIN_TONES,
  STYLES,
  UNDERTONES,
} from "./enums";
import { GARMENT_FITS, MAX_GARMENT_PHOTOS, PATTERNS, PRINT_PLACEMENTS, type GarmentTags, type PhotoView } from "./garment";
import type { GarmentReviewData } from "./garment-review";
import { MAX_ACCESSORIES, type MissingPiece, type OutfitReviewData, type SuggestedOutfit } from "./outfit";

/** Contratos de los endpoints /api/ai/*, compartidos entre cliente y servidor. */

export const IMAGE_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/** ~1.5 MB de imagen en base64; el cliente comprime a 1280 px antes de enviar. */
export const MAX_IMAGE_BASE64_LENGTH = 2_000_000;

/** La IA que llena la ficha ve todas las fotos de la prenda (la galería). */
export const MAX_ANALYSIS_IMAGES = MAX_GARMENT_PHOTOS;
/**
 * Entre todas las fotos (base64), para no pasar el límite del cuerpo de la petición (~4.5 MB en Vercel).
 * El cliente manda la principal a 1280 px y las demás reducidas (`AI_EXTRA_MAX_SIDE`).
 */
export const MAX_ANALYSIS_TOTAL_BASE64 = 3_600_000;

const analysisImageSchema = z.object({
  base64: z
    .string()
    .min(100, "Falta la imagen")
    .max(MAX_IMAGE_BASE64_LENGTH, "La imagen es demasiado grande")
    .regex(/^[A-Za-z0-9+/=]+$/, "La imagen debe ir en base64 sin prefijo data:"),
  mediaType: z.enum(IMAGE_MEDIA_TYPES),
});

/** Las fotos de una prenda, la principal primero. También acepta el formato anterior (una sola foto). */
export const garmentAnalysisRequestSchema = z.preprocess(
  (raw) => {
    if (raw && typeof raw === "object" && !("images" in raw) && "imageBase64" in raw) {
      const legacy = raw as { imageBase64?: unknown; mediaType?: unknown };
      return { images: [{ base64: legacy.imageBase64, mediaType: legacy.mediaType }] };
    }
    return raw;
  },
  z.object({
    images: z
      .array(analysisImageSchema)
      .min(1, "Falta la imagen")
      .max(MAX_ANALYSIS_IMAGES, `Máximo ${MAX_ANALYSIS_IMAGES} fotos por prenda`)
      .refine(
        (images) => images.reduce((sum, image) => sum + image.base64.length, 0) <= MAX_ANALYSIS_TOTAL_BASE64,
        "Las fotos pesan demasiado juntas",
      ),
  }),
);
export type GarmentAnalysisRequest = z.infer<typeof garmentAnalysisRequestSchema>;
/** La ficha con la vista de cada foto; `photoView` (la de la principal) queda por compatibilidad. */
export type GarmentAnalysisTags = GarmentTags & { photoView: PhotoView };
/** `model` es el modelo que respondió (se guarda en la prenda). */
export type GarmentAnalysisResponse = { tags: GarmentAnalysisTags; model: string };

// ── La Cabina ───────────────────────────────────────────────────────────────

/** Lo que la IA necesita saber de la persona (sin nombre ni foto). */
export const aiProfileSchema = z.object({
  clothingLine: z.enum(CLOTHING_LINES).optional(),
  age: z.number().int().min(10).max(110).optional(),
  heightCm: z.number().min(100).max(250).optional(),
  weightKg: z.number().min(25).max(300).optional(),
  build: z.enum(BUILDS).optional(),
  bodyShape: z.enum(BODY_SHAPES).optional(),
  skinTone: z.enum(SKIN_TONES).optional(),
  undertone: z.enum(UNDERTONES).optional(),
  fitPreference: z.enum(FIT_PREFERENCES).optional(),
  styles: z.array(z.enum(STYLES)).max(STYLES.length),
  favoriteColors: z.array(z.enum(COLOR_FAMILIES)).max(COLOR_FAMILIES.length),
  avoidColors: z.array(z.enum(COLOR_FAMILIES)).max(COLOR_FAMILIES.length),
  notes: z.string().max(500).optional(),
});
export type AiProfile = z.infer<typeof aiProfileSchema>;

/** Ficha de texto de una prenda para la IA (sin fotos: La Cabina no gasta en imágenes). */
export const aiCatalogItemSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().max(80),
  type: z.enum(GARMENT_TYPE_KEYS),
  formality: z.enum(FORMALITIES),
  seasons: z.array(z.enum(SEASONS)).max(SEASONS.length),
  colors: z.array(z.string().max(30)).max(4),
  colorFamilies: z.array(z.enum(COLOR_FAMILIES)).max(3),
  pattern: z.enum(PATTERNS),
  printPlacement: z.enum(PRINT_PLACEMENTS),
  fit: z.enum(GARMENT_FITS).nullable(),
  material: z.string().max(40).nullable(),
  occasions: z.array(z.enum(OCCASIONS)).max(OCCASIONS.length),
  styles: z.array(z.enum(STYLES)).max(3),
  description: z.string().max(300),
  /** Estado que marcó la persona (nueva, usada o vieja); null si no lo ha marcado. */
  condition: z.enum(GARMENT_CONDITIONS).nullable().catch(null),
  /** Calificación del estado del 1 al 10 que puso la persona; null si no la puso (entonces cuenta `condition`). */
  conditionScore: z.number().int().min(1).max(10).nullable().catch(null),
  favorite: z.boolean(),
  timesWorn: z.number().int().min(0),
  lastWorn: z.string().regex(DATE_KEY_PATTERN).nullable(),
});
export type AiCatalogItem = z.infer<typeof aiCatalogItemSchema>;

export const MAX_CATALOG_SIZE = 400;

/**
 * El clima del día para el que se viste. Lo consulta el navegador en Open-Meteo; al servidor (y a Claude) solo
 * llegan los números, nunca la ciudad ni la ubicación.
 */
export const aiWeatherSchema = z.object({
  /** Día del pronóstico (AAAA-MM-DD, en la hora del lugar). */
  date: z.string().regex(DATE_KEY_PATTERN),
  /** Código del clima de la Organización Meteorológica Mundial (WMO): 0 despejado, 61 lluvia ligera… */
  code: z.number().int().min(0).max(99),
  tempMinC: z.number().min(-60).max(60),
  tempMaxC: z.number().min(-60).max(60),
  /** Sensación térmica (con viento y humedad). */
  feelsMinC: z.number().min(-80).max(80),
  feelsMaxC: z.number().min(-80).max(80),
  /** Probabilidad máxima de lluvia del día (%); null si el pronóstico no la trae. */
  rainChance: z.number().min(0).max(100).nullable(),
  rainMm: z.number().min(0).max(2000),
  windKmh: z.number().min(0).max(400),
  uvIndex: z.number().min(0).max(25).nullable(),
});
export type AiWeather = z.infer<typeof aiWeatherSchema>;

export const outfitsRequestSchema = z.object({
  formality: z.enum(FORMALITIES, { error: "Elige la formalidad" }),
  season: z.enum(SEASONS).nullable(),
  occasion: z.enum(OCCASIONS).nullable(),
  notes: z.string().trim().max(300, "Las notas son demasiado largas"),
  /** Fecha local de la persona (AAAA-MM-DD), para saber qué no ha usado últimamente. */
  today: z.string().regex(DATE_KEY_PATTERN),
  /** Prendas con candado: deben ir en todos los outfits. */
  lockedIds: z.array(z.string().max(64)).max(8),
  /** Prendas que no se deben usar. */
  avoidIds: z.array(z.string().max(64)).max(200),
  /** Outfits que ya vio (ids de prendas), para no repetirlos al volver a generar. */
  previous: z.array(z.array(z.string().max(64)).max(12)).max(12),
  /** El clima de su ciudad o de su ubicación, si lo eligió. */
  weather: aiWeatherSchema.nullable().optional(),
  profile: aiProfileSchema,
  catalog: z
    .array(aiCatalogItemSchema)
    .min(1, "Tu clóset está vacío")
    .max(MAX_CATALOG_SIZE, `La cabina trabaja con hasta ${MAX_CATALOG_SIZE} prendas`),
});
export type OutfitsRequest = z.infer<typeof outfitsRequestSchema>;

export type OutfitsResponse = {
  outfits: SuggestedOutfit[];
  missingPieces: MissingPiece[];
  note: string | null;
  /** El clóset (ya filtrado) tenía calzado que va: entonces un outfit sin calzado rompe una regla dura. */
  requireShoes: boolean;
  model: string;
  /** Costo aproximado de esta generación en dólares. */
  estimatedUSD: number | null;
};

// ── Análisis de un outfit ───────────────────────────────────────────────────

const slotIdSchema = z.string().min(1).max(64).optional();

/** Prendas del outfit por lugar (ids del catálogo). */
export const outfitItemsRequestSchema = z.object({
  headwear: slotIdSchema,
  outerwear: slotIdSchema,
  top: slotIdSchema,
  onepiece: slotIdSchema,
  bottom: slotIdSchema,
  footwear: slotIdSchema,
  accessories: z.array(z.string().min(1).max(64)).max(MAX_ACCESSORIES),
});

export const outfitReviewRequestSchema = z.object({
  items: outfitItemsRequestSchema,
  /** Para qué formalidad y temporada se califica. */
  formality: z.enum(FORMALITIES),
  season: z.enum(SEASONS).nullable(),
  occasion: z.enum(OCCASIONS).nullable(),
  /** Una opción de La Cabina con calzado disponible: sin calzado rompe una regla dura (igual que al armarla). */
  requireShoes: z.boolean().optional(),
  today: z.string().regex(DATE_KEY_PATTERN),
  profile: aiProfileSchema,
  /** El clóset (fichas de texto, sin fotos), con las prendas del outfit aunque estén archivadas. */
  catalog: z
    .array(aiCatalogItemSchema)
    .min(1, "Tu clóset está vacío")
    .max(MAX_CATALOG_SIZE, `El análisis trabaja con hasta ${MAX_CATALOG_SIZE} prendas`),
});
export type OutfitReviewRequest = z.infer<typeof outfitReviewRequestSchema>;
export type OutfitReviewResponse = { review: OutfitReviewData };

// ── Análisis de una prenda ──────────────────────────────────────────────────

export const garmentReviewRequestSchema = z.object({
  /** La prenda a analizar (debe venir en el catálogo). */
  garmentId: z.string().min(1).max(64),
  today: z.string().regex(DATE_KEY_PATTERN),
  profile: aiProfileSchema,
  /** El clóset (fichas de texto, sin fotos), con la prenda aunque esté archivada. */
  catalog: z
    .array(aiCatalogItemSchema)
    .min(1, "Tu clóset está vacío")
    .max(MAX_CATALOG_SIZE, `El análisis trabaja con hasta ${MAX_CATALOG_SIZE} prendas`),
  /**
   * Prendas del catálogo que están en la lavandería: cuentan para la calificación (siguen siendo suyas), pero no
   * van en los outfits que proponga el estilista.
   */
  unavailableIds: z.array(z.string().min(1).max(64)).max(MAX_CATALOG_SIZE).optional(),
});
export type GarmentReviewRequest = z.infer<typeof garmentReviewRequestSchema>;
export type GarmentReviewResponse = { review: GarmentReviewData };

export const API_ERROR_CODES = [
  "UNAUTHENTICATED",
  "INVALID_TOKEN",
  "AI_NOT_ALLOWED",
  "BAD_REQUEST",
  "AI_BUSY",
  "AI_UNAVAILABLE",
  "AI_REFUSED",
  "AI_BAD_OUTPUT",
  "AI_MISCONFIGURED",
  "OUT_OF_CREDITS",
  "TRYON_FAILED",
  "INTERNAL",
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];
export type ApiErrorBody = { error: { code: ApiErrorCode; message: string } };
