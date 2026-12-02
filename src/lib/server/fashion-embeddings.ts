import "server-only";
import path from "node:path";
import { AutoProcessor, AutoTokenizer, env, RawImage, SiglipTextModel, SiglipVisionModel } from "@huggingface/transformers";
import { encodeEmbedding, FASHION_EMBEDDING_DTYPE, FASHION_EMBEDDING_MODEL } from "@/lib/embeddings";
import { CLAUDE_TAG_MODEL, parseWithClaude } from "./anthropic";
import { ApiError } from "./http";
import { FASHION_QUERY_SYSTEM, fashionQuerySchema } from "./prompts/fashion-query";

/**
 * Huellas de estilo con FashionSigLIP (Marqo), corriendo aquí mismo con Transformers.js y ONNX Runtime:
 * las fotos no salen a otro servicio. Los pesos (~205 MB en q8) se descargan de Hugging Face la primera
 * vez a `.cache/huggingface` (ignorada por git) y se quedan en memoria mientras viva el servidor.
 */
env.cacheDir = process.env.FASHION_MODEL_CACHE_DIR || path.join(process.cwd(), ".cache", "huggingface");
env.allowLocalModels = false;

type Callable = (inputs: unknown) => Promise<Record<string, { normalize: () => { tolist: () => number[][] } }>>;
type VisionParts = { processor: (image: RawImage) => Promise<unknown>; model: Callable };
type TextParts = { tokenizer: (texts: string[], options: Record<string, unknown>) => unknown; model: Callable };

let vision: Promise<VisionParts> | null = null;
let text: Promise<TextParts> | null = null;

function modelError(error: unknown): ApiError {
  console.error("[fashion-siglip] no se pudo cargar el modelo", error);
  return new ApiError(503, "AI_UNAVAILABLE", "No se pudo cargar el modelo de huellas de estilo. Intenta de nuevo en un momento.");
}

function loadVision(): Promise<VisionParts> {
  vision ??= Promise.all([
    AutoProcessor.from_pretrained(FASHION_EMBEDDING_MODEL),
    SiglipVisionModel.from_pretrained(FASHION_EMBEDDING_MODEL, { dtype: FASHION_EMBEDDING_DTYPE }),
  ])
    .then(([processor, model]) => ({ processor: processor as unknown as VisionParts["processor"], model: model as unknown as Callable }))
    .catch((error: unknown) => {
      vision = null;
      throw modelError(error);
    });
  return vision;
}

function loadText(): Promise<TextParts> {
  text ??= Promise.all([
    AutoTokenizer.from_pretrained(FASHION_EMBEDDING_MODEL),
    SiglipTextModel.from_pretrained(FASHION_EMBEDDING_MODEL, { dtype: FASHION_EMBEDDING_DTYPE }),
  ])
    .then(([tokenizer, model]) => ({ tokenizer: tokenizer as unknown as TextParts["tokenizer"], model: model as unknown as Callable }))
    .catch((error: unknown) => {
      text = null;
      throw modelError(error);
    });
  return text;
}

/** Huella de una foto (JPEG, PNG o WebP), normalizada y codificada para guardarla. */
export async function embedImage(bytes: Uint8Array, type: string): Promise<string> {
  const { processor, model } = await loadVision();
  let image: RawImage;
  try {
    image = await RawImage.fromBlob(new Blob([new Uint8Array(bytes)], { type }));
  } catch {
    throw new ApiError(400, "BAD_REQUEST", "No se pudo leer la foto de la prenda.");
  }
  const { image_embeds } = await model(await processor(image));
  return encodeEmbedding(image_embeds.normalize().tolist()[0]);
}

/** Huella de una búsqueda ya en inglés (SigLIP se entrenó con relleno hasta la longitud máxima). */
export async function embedEnglishText(query: string): Promise<string> {
  const { tokenizer, model } = await loadText();
  const { text_embeds } = await model(tokenizer([query], { padding: "max_length", truncation: true }));
  return encodeEmbedding(text_embeds.normalize().tolist()[0]);
}

const translations = new Map<string, string>();
const MAX_CACHED_TRANSLATIONS = 300;

/** Traduce y describe la búsqueda en inglés con términos de moda (se recuerdan las últimas 300). */
export async function toEnglishFashionQuery(search: string): Promise<string> {
  const key = search.trim().toLowerCase().replace(/\s+/g, " ");
  const cached = translations.get(key);
  if (cached) return cached;
  const { data, usage } = await parseWithClaude({
    model: CLAUDE_TAG_MODEL,
    system: FASHION_QUERY_SYSTEM,
    effort: "low",
    schema: fashionQuerySchema,
    content: [{ type: "text", text: search.trim() }],
  });
  console.info(`[claude] fashion-query ${usage.model} in=${usage.inputTokens} out=${usage.outputTokens} ≈ US$${usage.estimatedUSD?.toFixed(5) ?? "?"}`);
  const query = data.query.trim().replace(/\s+/g, " ").slice(0, 300) || search.trim();
  if (translations.size >= MAX_CACHED_TRANSLATIONS) translations.delete(translations.keys().next().value!);
  translations.set(key, query);
  return query;
}
