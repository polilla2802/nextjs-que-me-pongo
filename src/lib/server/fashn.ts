import "server-only";
import Fashn, { APIError } from "fashn";
import { TRY_ON_MODE_INFO, type TryOnMode, type TryOnStepRequest, type TryOnStepResponse } from "@/lib/schemas/tryon";
import { ApiError } from "./http";

/** Modelo de try-on (decisión de la fase 0: tryon-max; tryon-v1.6 queda como alternativa). */
export const FASHN_MODEL: "tryon-max" | "tryon-v1.6" = process.env.FASHN_MODEL === "tryon-v1.6" ? "tryon-v1.6" : "tryon-max";

const MAX_DOWNLOAD_BYTES = 12 * 1024 * 1024;

let client: Fashn | undefined;

function getClient(): Fashn {
  if (!process.env.FASHN_API_KEY?.trim()) {
    throw new ApiError(500, "AI_MISCONFIGURED", "Falta FASHN_API_KEY en el servidor.");
  }
  client ??= new Fashn({ maxRetries: 1, timeout: 60_000 });
  return client;
}

const INVALID_PHOTO = () => new ApiError(400, "BAD_REQUEST", "Esa foto no es de tu clóset.");

/**
 * Solo acepta URLs de descarga de nuestro bucket y de la carpeta del usuario verificado
 * (así nadie puede pedirle al servidor fotos ajenas ni otras direcciones).
 */
export function ownStoragePath(url: string, uid: string, bucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw INVALID_PHOTO();
  }
  const emulator =
    process.env.NODE_ENV !== "production" &&
    process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true" &&
    parsed.protocol === "http:" &&
    parsed.host === "127.0.0.1:9199";
  const official = parsed.protocol === "https:" && parsed.host === "firebasestorage.googleapis.com";
  const prefix = `/v0/b/${bucket}/o/`;
  if (!bucket || !(official || emulator) || !parsed.pathname.startsWith(prefix)) throw INVALID_PHOTO();
  let objectPath: string;
  try {
    objectPath = decodeURIComponent(parsed.pathname.slice(prefix.length));
  } catch {
    throw INVALID_PHOTO();
  }
  if (!objectPath.startsWith(`users/${uid}/`) || objectPath.split("/").includes("..")) throw INVALID_PHOTO();
  return objectPath;
}

/** Descarga una imagen y la convierte en data URI (FASHN no se queda con copias de las entradas en base64). */
async function fetchAsDataUri(url: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: "error" });
  } catch {
    throw new ApiError(503, "AI_UNAVAILABLE", "No se pudo descargar una de las fotos. Intenta de nuevo.");
  }
  const type = (response.headers.get("content-type") ?? "").split(";")[0].trim();
  if (!response.ok || !/^image\/(jpeg|png|webp)$/.test(type)) {
    throw new ApiError(400, "BAD_REQUEST", "No se pudo leer una de las fotos. Vuelve a subirla.");
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_DOWNLOAD_BYTES) throw new ApiError(400, "BAD_REQUEST", "Una de las fotos es demasiado grande.");
  return `data:${type};base64,${bytes.toString("base64")}`;
}

/** Siempre se pide conservar a la persona y la escena (sin esto, el modelo a veces pega la foto del producto). */
const KEEP_SCENE = "Keep the person's face, pose, accessories and the background unchanged.";

/**
 * Instrucciones cortas para tryon-max. Describen la prenda misma (dónde va su estampado),
 * nunca "la foto del producto": mencionarla hace que el modelo la dibuje en la escena.
 */
export function tryOnPrompt(garment: Pick<TryOnStepRequest["garment"], "category" | "view" | "printPlacement">): string {
  const parts: string[] = [];
  switch (garment.printPlacement) {
    case "espalda":
      parts.push("The graphic is printed on the back of this garment; the front is plain with no print.");
      break;
    case "frente":
      parts.push("The graphic is printed on the front of this garment.");
      break;
    case "frente_y_espalda":
      parts.push("This garment has graphics on the front and on the back.");
      break;
    case "manga":
      parts.push("The graphic is printed on the sleeve of this garment.");
      break;
    default:
      // Foto de espalda sin estampado: que no invente detalles al frente.
      if (garment.view === "espalda") parts.push("The front of this garment looks like its back, with no extra details.");
  }
  if (garment.category === "outerwear") parts.push("Wear it open over the current top.");
  parts.push(KEEP_SCENE);
  return parts.join(" ");
}

const V16_CATEGORY = { top: "tops", outerwear: "tops", bottom: "bottoms", onepiece: "one-pieces" } as const;

type FashnParams = Parameters<Fashn["predictions"]["subscribe"]>[0];

export function buildFashnParams(input: {
  modelUri: string;
  garmentUri: string;
  garment: TryOnStepRequest["garment"];
  mode: TryOnMode;
}): FashnParams {
  if (FASHN_MODEL === "tryon-v1.6") {
    const category = V16_CATEGORY[input.garment.category as keyof typeof V16_CATEGORY];
    if (!category) throw new ApiError(400, "BAD_REQUEST", "Este modelo de try-on solo prueba ropa, no calzado, gorras ni accesorios.");
    return {
      model_name: "tryon-v1.6",
      inputs: {
        model_image: input.modelUri,
        garment_image: input.garmentUri,
        category,
        mode: input.mode === "fast" ? "performance" : "quality",
        output_format: "jpeg",
        return_base64: true,
      },
    } as FashnParams;
  }
  return {
    model_name: "tryon-max",
    inputs: {
      model_image: input.modelUri,
      product_image: input.garmentUri,
      // La API acepta "fast" aunque el tipo del SDK todavía no lo incluya (se comprobó en la fase 0).
      generation_mode: input.mode,
      resolution: "1k",
      prompt: tryOnPrompt(input.garment),
      output_format: "jpeg",
      return_base64: true,
    },
  } as FashnParams;
}

function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof APIError) {
    const body = (error.error && typeof error.error === "object" ? error.error : {}) as { error?: string; name?: string; message?: string };
    const text = `${body.error ?? body.name ?? ""} ${body.message ?? error.message}`;
    if (error.status === 429 && /credit/i.test(text)) {
      return new ApiError(402, "OUT_OF_CREDITS", "Se acabaron los créditos de FASHN. Recarga en fashn.ai para seguir probándote ropa.");
    }
    if (error.status === 429) return new ApiError(503, "AI_BUSY", "El probador está saturado. Intenta en un minuto.");
    if (error.status === 401 || error.status === 403) {
      return new ApiError(500, "AI_MISCONFIGURED", "La llave de FASHN no es válida o no tiene permisos.");
    }
    if (error.status === 400 || error.status === 422) {
      console.error("[fashn] solicitud rechazada", error.status, text);
      return new ApiError(400, "TRYON_FAILED", "El probador no aceptó una de las fotos. Prueba con otra foto de cuerpo completo o de la prenda.");
    }
    return new ApiError(503, "AI_UNAVAILABLE", "El probador no está disponible ahorita. Intenta de nuevo.");
  }
  throw error;
}

/** Un paso del try-on: pone UNA prenda sobre la foto (FASHN cobra por prenda). */
export async function runFashn(input: {
  modelUri: string;
  garmentUri: string;
  garment: TryOnStepRequest["garment"];
  mode: TryOnMode;
}): Promise<TryOnStepResponse> {
  const params = buildFashnParams(input);
  const started = performance.now();
  let result: Awaited<ReturnType<Fashn["predictions"]["subscribe"]>>;
  try {
    result = await getClient().predictions.subscribe({ ...params, timeout: 120_000 });
  } catch (error) {
    throw toApiError(error);
  }
  const output = result.output?.[0];
  if (result.status !== "completed" || !output) {
    console.error("[fashn] no se completó", result.status, result.error);
    throw new ApiError(
      502,
      "TRYON_FAILED",
      result.status === "time_out"
        ? "El probador tardó demasiado. Intenta de nuevo."
        : "El probador no pudo generar la imagen. Prueba con otra foto o prenda.",
    );
  }
  // FASHN responde "data:image/jpg;…"; se normaliza al tipo estándar.
  const image = (output.startsWith("data:") ? output : await fetchAsDataUri(output)).replace(/^data:image\/jpg;/, "data:image/jpeg;");
  const seconds = Math.round((performance.now() - started) / 100) / 10;
  const creditsUsed = result.creditsUsed ?? TRY_ON_MODE_INFO[input.mode].credits;
  console.info(`[fashn] ${params.model_name} ${input.mode} créditos=${creditsUsed} ${seconds}s`);
  return { image, creditsUsed, model: params.model_name, seconds };
}

/** Valida y descarga las fotos (solo del usuario) y corre el paso en FASHN. */
export async function runTryOnStep(input: TryOnStepRequest, uid: string): Promise<TryOnStepResponse> {
  ownStoragePath(input.garment.url, uid);
  if (input.model.kind === "photo") ownStoragePath(input.model.url, uid);
  const [garmentUri, modelUri] = await Promise.all([
    fetchAsDataUri(input.garment.url),
    input.model.kind === "photo" ? fetchAsDataUri(input.model.url) : Promise.resolve(input.model.image),
  ]);
  return runFashn({ modelUri, garmentUri, garment: input.garment, mode: input.mode });
}
