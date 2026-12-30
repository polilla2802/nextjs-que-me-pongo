import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import Fashn, { APIError } from "fashn";
import {
  TRY_ON_MODE_INFO,
  type TryOnMode,
  type TryOnStartResponse,
  type TryOnStatusRequest,
  type TryOnStatusResponse,
  type TryOnStepRequest,
} from "@/lib/schemas/tryon";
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
export function tryOnPrompt(
  garment: Pick<TryOnStepRequest["garment"], "category" | "view" | "printPlacement"> & Partial<Pick<TryOnStepRequest["garment"], "type">>,
): string {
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
  // La guayabera se lleva por fuera, nunca fajada.
  if (garment.type === "guayabera") parts.push("Wear it untucked, hanging loose over the waistband.");
  parts.push(KEEP_SCENE);
  return parts.join(" ");
}

const V16_CATEGORY = { top: "tops", outerwear: "tops", bottom: "bottoms", onepiece: "one-pieces" } as const;

type FashnParams = Parameters<Fashn["predictions"]["run"]>[0];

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

// ── Iniciar y consultar (peticiones cortas; la app consulta el estado cada pocos segundos) ──
//
// Antes se esperaba la imagen en una sola petición con límite de 120 s. Si FASHN tardaba más, el servidor se
// rendía pero FASHN seguía y cobraba la prenda sin que la persona viera el resultado. Ahora no hay límite fijo.

type FashnStatus = Awaited<ReturnType<Fashn["predictions"]["status"]>>;

function signingSecret(): string {
  const secret = process.env.TRYON_SIGNING_SECRET?.trim() || process.env.FASHN_API_KEY?.trim();
  if (!secret) throw new ApiError(500, "AI_MISCONFIGURED", "Falta FASHN_API_KEY en el servidor.");
  return secret;
}

/** Firma el id del trabajo con el usuario: solo quien lo inició puede consultarlo. */
export function signPrediction(uid: string, predictionId: string, secret = signingSecret()): string {
  return createHmac("sha256", secret).update(`${uid}:${predictionId}`).digest("hex");
}

export function verifyPrediction(uid: string, predictionId: string, token: string, secret = signingSecret()): boolean {
  const expected = Buffer.from(signPrediction(uid, predictionId, secret), "hex");
  const received = Buffer.from(token, "hex");
  return expected.length === received.length && timingSafeEqual(expected, received);
}

/** Motivos de FASHN en español (los intentos fallidos no se cobran). */
function describeFashnFailure(error: FashnStatus["error"]): string {
  switch (error?.name) {
    case "PoseError":
      return "FASHN no reconoció tu postura. Usa una foto de cuerpo completo, de frente y con los brazos un poco separados.";
    case "ImageLoadError":
      return "FASHN no pudo leer una de las fotos. Vuelve a subirla e intenta de nuevo.";
    case "ContentModerationError":
      return "FASHN rechazó una de las fotos por su contenido. Prueba con otra.";
    default:
      return "FASHN no pudo generar la imagen. Intenta de nuevo: los intentos fallidos no se cobran.";
  }
}

/** Traduce el estado de FASHN a la respuesta para la app (función pura, se prueba sin red). */
export function mapFashnStatus(status: Pick<FashnStatus, "status" | "output" | "error">, creditsHeader: string | null, mode: TryOnMode): TryOnStatusResponse | { status: "completed-url"; url: string; creditsUsed: number } {
  if (status.status === "starting" || status.status === "in_queue" || status.status === "processing") return { status: status.status };
  if (status.status === "completed") {
    const output = status.output?.[0];
    if (!output) return { status: "failed", message: describeFashnFailure(null) };
    const creditsUsed = Number(creditsHeader) > 0 ? Number(creditsHeader) : TRY_ON_MODE_INFO[mode].credits;
    // FASHN responde "data:image/jpg;…"; se normaliza al tipo estándar.
    if (output.startsWith("data:")) return { status: "completed", image: output.replace(/^data:image\/jpg;/, "data:image/jpeg;"), creditsUsed };
    return { status: "completed-url", url: output, creditsUsed };
  }
  if (status.status === "canceled" || status.status === "time_out") {
    return { status: "failed", message: "FASHN canceló esta prenda. Intenta de nuevo: no se cobra." };
  }
  console.error("[fashn] falló", status.error);
  return { status: "failed", message: describeFashnFailure(status.error) };
}

/** Inicia UNA prenda en FASHN (fotos ya en data URI) y devuelve el id del trabajo. */
export async function startFashnPrediction(input: {
  modelUri: string;
  garmentUri: string;
  garment: TryOnStepRequest["garment"];
  mode: TryOnMode;
}): Promise<{ predictionId: string; model: string }> {
  const params = buildFashnParams(input);
  let run: Awaited<ReturnType<Fashn["predictions"]["run"]>>;
  try {
    run = await getClient().predictions.run(params);
  } catch (error) {
    throw toApiError(error);
  }
  if (!run.id || run.error) {
    console.error("[fashn] no inició", run.error);
    throw new ApiError(502, "TRYON_FAILED", "FASHN no pudo iniciar la prenda. Intenta de nuevo.");
  }
  console.info(`[fashn] inició ${params.model_name} ${input.mode} ${run.id}`);
  return { predictionId: run.id, model: params.model_name };
}

/** Consulta un trabajo de FASHN; cuando termina devuelve la imagen y los créditos cobrados. */
export async function fashnPredictionStatus(predictionId: string, mode: TryOnMode): Promise<TryOnStatusResponse> {
  let result: { data: FashnStatus; response: Response };
  try {
    result = await getClient().predictions.status(predictionId).withResponse();
  } catch (error) {
    throw toApiError(error);
  }
  const mapped = mapFashnStatus(result.data, result.response.headers.get("x-fashn-credits-used"), mode);
  if (mapped.status === "completed-url") {
    return { status: "completed", image: await fetchAsDataUri(mapped.url), creditsUsed: mapped.creditsUsed };
  }
  if (mapped.status === "completed") console.info(`[fashn] terminó ${predictionId} créditos=${mapped.creditsUsed}`);
  return mapped;
}

/** Valida y descarga las fotos (solo del usuario) e inicia la prenda en FASHN. */
export async function startTryOnStep(input: TryOnStepRequest, uid: string): Promise<TryOnStartResponse> {
  ownStoragePath(input.garment.url, uid);
  if (input.model.kind === "photo") ownStoragePath(input.model.url, uid);
  const [garmentUri, modelUri] = await Promise.all([
    fetchAsDataUri(input.garment.url),
    input.model.kind === "photo" ? fetchAsDataUri(input.model.url) : Promise.resolve(input.model.image),
  ]);
  const { predictionId, model } = await startFashnPrediction({ modelUri, garmentUri, garment: input.garment, mode: input.mode });
  return { predictionId, token: signPrediction(uid, predictionId), model };
}

/** Consulta una prenda iniciada por este mismo usuario. */
export async function checkTryOnStep(input: TryOnStatusRequest, uid: string): Promise<TryOnStatusResponse> {
  if (!verifyPrediction(uid, input.predictionId, input.token)) {
    throw new ApiError(403, "BAD_REQUEST", "Ese try-on no es tuyo.");
  }
  return fashnPredictionStatus(input.predictionId, input.mode);
}
