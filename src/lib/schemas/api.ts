import { z } from "zod";
import type { GarmentTags } from "./garment";

/** Contratos de los endpoints /api/ai/*, compartidos entre cliente y servidor. */

export const IMAGE_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/** ~1.5 MB de imagen en base64; el cliente comprime a 1280 px antes de enviar. */
export const MAX_IMAGE_BASE64_LENGTH = 2_000_000;

export const garmentAnalysisRequestSchema = z.object({
  imageBase64: z
    .string()
    .min(100, "Falta la imagen")
    .max(MAX_IMAGE_BASE64_LENGTH, "La imagen es demasiado grande")
    .regex(/^[A-Za-z0-9+/=]+$/, "La imagen debe ir en base64 sin prefijo data:"),
  mediaType: z.enum(IMAGE_MEDIA_TYPES),
});
export type GarmentAnalysisRequest = z.infer<typeof garmentAnalysisRequestSchema>;
/** `model` es el modelo que respondió (se guarda en la prenda). */
export type GarmentAnalysisResponse = { tags: GarmentTags; model: string };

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
  "INTERNAL",
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];
export type ApiErrorBody = { error: { code: ApiErrorCode; message: string } };
