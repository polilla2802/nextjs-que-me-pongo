import type { DeclutterRequest, DeclutterResponse } from "@/lib/schemas/declutter";
import { getFirebaseAuth } from "@/lib/firebase/client";
import type {
  ApiErrorBody,
  ApiErrorCode,
  GarmentAnalysisResponse,
  GarmentReviewRequest,
  GarmentReviewResponse,
  OutfitReviewRequest,
  OutfitReviewResponse,
  OutfitsRequest,
  OutfitsResponse,
} from "@/lib/schemas/api";
import type { ShoppingRequest, ShoppingResponse } from "@/lib/schemas/shopping";
import type { TryOnStartResponse, TryOnStatusRequest, TryOnStatusResponse, TryOnStepRequest } from "@/lib/schemas/tryon";
import type { PreparedImage } from "./image";

export class AiRequestError extends Error {
  constructor(
    readonly code: ApiErrorCode | "NETWORK",
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "AiRequestError";
  }
}

const FALLBACK_MESSAGES: Partial<Record<ApiErrorCode | "NETWORK", string>> = {
  UNAUTHENTICATED: "Tu sesión expiró. Vuelve a entrar.",
  INVALID_TOKEN: "Tu sesión expiró. Vuelve a entrar.",
  AI_NOT_ALLOWED: "Tu cuenta no tiene acceso a la IA.",
  NETWORK: "No hubo conexión con el servidor. Revisa tu internet.",
};

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  return (
    typeof value === "object" &&
    value !== null &&
    "error" in value &&
    typeof (value as ApiErrorBody).error?.code === "string"
  );
}

async function send(path: string, body: unknown, forceRefresh: boolean, signal?: AbortSignal): Promise<Response> {
  const user = getFirebaseAuth().currentUser;
  if (!user) throw new AiRequestError("UNAUTHENTICATED", FALLBACK_MESSAGES.UNAUTHENTICATED!, 401);
  const token = await user.getIdToken(forceRefresh);
  try {
    return await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new AiRequestError("NETWORK", FALLBACK_MESSAGES.NETWORK!, 0);
  }
}

/** POST a /api/ai/* con el ID token de Firebase. Lanza AiRequestError con un mensaje listo para mostrar. */
export async function postAi<T>(path: string, body: unknown, { signal }: { signal?: AbortSignal } = {}): Promise<T> {
  let response = await send(path, body, false, signal);
  // El token pudo vencer justo ahora: se renueva una vez y se reintenta.
  if (response.status === 401) response = await send(path, body, true, signal);

  const payload: unknown = await response.json().catch(() => null);
  if (response.ok) return payload as T;
  if (isApiErrorBody(payload)) {
    const { code, message } = payload.error;
    throw new AiRequestError(code, message || FALLBACK_MESSAGES[code] || "Algo salió mal.", response.status);
  }
  throw new AiRequestError("INTERNAL", "El servidor respondió con un error. Intenta de nuevo.", response.status);
}

export function analyzeGarmentPhoto(image: PreparedImage, signal?: AbortSignal): Promise<GarmentAnalysisResponse> {
  return postAi<GarmentAnalysisResponse>(
    "/api/ai/garment-analysis",
    { imageBase64: image.base64, mediaType: "image/jpeg" },
    { signal },
  );
}

/** Inicia una prenda del probador en FASHN (sobre la foto o sobre el resultado anterior). */
export function startTryOnStep(body: TryOnStepRequest, signal?: AbortSignal): Promise<TryOnStartResponse> {
  return postAi<TryOnStartResponse>("/api/ai/try-on", body, { signal });
}

/** Consulta cómo va esa prenda; al terminar trae la imagen y los créditos cobrados. */
export function checkTryOnStep(body: TryOnStatusRequest, signal?: AbortSignal): Promise<TryOnStatusResponse> {
  return postAi<TryOnStatusResponse>("/api/ai/try-on/status", body, { signal });
}

/** La Cabina: pide hasta 3 outfits (Claude Sonnet con las fichas de texto de las prendas). */
export function requestOutfits(body: OutfitsRequest, signal?: AbortSignal): Promise<OutfitsResponse> {
  return postAi<OutfitsResponse>("/api/ai/outfits", body, { signal });
}

/** El estilista analiza un outfit: calificación con las reglas de moda, por qué funciona y cómo mejorarlo. */
export function requestOutfitReview(body: OutfitReviewRequest, signal?: AbortSignal): Promise<OutfitReviewResponse> {
  return postAi<OutfitReviewResponse>("/api/ai/outfit-analysis", body, { signal });
}

/** El estilista analiza una prenda: calificación con las reglas, por qué le favorece y outfits con su clóset. */
export function requestGarmentReview(body: GarmentReviewRequest, signal?: AbortSignal): Promise<GarmentReviewResponse> {
  return postAi<GarmentReviewResponse>("/api/ai/garment-review", body, { signal });
}

/** Qué comprar en SHEIN: prendas con talla, precio estimado y búsqueda (Claude Sonnet con las fichas del clóset). */
export function requestShopping(body: ShoppingRequest, signal?: AbortSignal): Promise<ShoppingResponse> {
  return postAi<ShoppingResponse>("/api/ai/shopping", body, { signal });
}

/** Depurar el clóset: el estilista revisa las candidatas de las reglas y propone reemplazos. */
export function requestDeclutter(body: DeclutterRequest, signal?: AbortSignal): Promise<DeclutterResponse> {
  return postAi<DeclutterResponse>("/api/ai/declutter", body, { signal });
}

export function describeAiError(error: unknown): string {
  if (error instanceof AiRequestError) return error.message;
  return "Algo salió mal con la IA. Intenta de nuevo.";
}
