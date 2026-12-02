import "server-only";
import Anthropic, { AnthropicError } from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { BetaContentBlockParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { z } from "zod";
import { ApiError } from "./http";

/** Etiquetar prendas: se llama con cada foto, así que va un modelo rápido y barato. */
export const CLAUDE_TAG_MODEL = process.env.CLAUDE_TAG_MODEL || "claude-haiku-5-5";
/** Armar outfits y sugerir compras: necesita razonar sobre estilo y combinaciones. */
export const CLAUDE_SUGGEST_MODEL = process.env.CLAUDE_SUGGEST_MODEL || "claude-sonnet-5-5";
/** Analizar un outfit (el estilista): calificación con las reglas de moda, por qué funciona y cómo mejorarlo. */
export const CLAUDE_ANALYSIS_MODEL = process.env.CLAUDE_ANALYSIS_MODEL || "claude-sonnet-5-5";

type Prices = { input: number; output: number; cacheWrite: number; cacheRead: number };

/** USD por millón de tokens (cache write = escritura de 5 min). Solo para estimar costos en logs y pruebas. */
const PRICES_BY_MODEL: Record<string, Prices> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  "claude-opus-5-5": { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
};

/** Haiku no tiene fallback del servidor ante rechazos; Sonnet y Opus sí. */
function supportsServerFallback(model: string): boolean {
  return !model.startsWith("claude-haiku");
}

export type ClaudeUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** null si no conocemos el precio del modelo. */
  estimatedUSD: number | null;
};

let client: Anthropic | undefined;

function getClient(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new ApiError(500, "AI_MISCONFIGURED", "Falta ANTHROPIC_API_KEY en el servidor.");
  }
  // Un reintento y 50 s de espera para no pasar el maxDuration de 60 s de las rutas.
  client ??= new Anthropic({ maxRetries: 1, timeout: 50_000 });
  return client;
}

function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof Anthropic.RateLimitError) {
    return new ApiError(503, "AI_BUSY", "La IA está saturada en este momento. Intenta en un minuto.");
  }
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new ApiError(500, "AI_MISCONFIGURED", "La llave de Anthropic no es válida o no tiene permisos.");
  }
  if (error instanceof Anthropic.BadRequestError) {
    console.error("[claude] solicitud rechazada", error.message);
    return new ApiError(502, "AI_BAD_OUTPUT", "La IA no pudo procesar la solicitud. Intenta de nuevo.");
  }
  if (error instanceof Anthropic.APIError) {
    // 5xx, 529 (sobrecarga) y errores de conexión.
    return new ApiError(503, "AI_UNAVAILABLE", "La IA no está disponible ahorita. Intenta de nuevo.");
  }
  if (error instanceof AnthropicError) {
    // La respuesta no cumplió el esquema (o la IA se negó y no hubo JSON).
    console.error("[claude] salida inválida", error.message);
    return new ApiError(502, "AI_BAD_OUTPUT", "La IA respondió en un formato inesperado. Intenta de nuevo.");
  }
  throw error;
}

/**
 * Llama a Claude con salida estructurada validada por zod.
 * Incluye fallbacks del servidor ante rechazos y traduce los errores a ApiError.
 */
export async function parseWithClaude<T extends z.ZodType>(options: {
  model: string;
  system: string;
  /** Contenido del usuario; un bloque de texto con `cache_control` cachea todo lo anterior a él. */
  content: BetaContentBlockParam[];
  schema: T;
  effort: "low" | "medium" | "high";
  maxTokens?: number;
  /** Tiempo máximo por intento (ms); por defecto el del cliente (50 s). */
  timeoutMs?: number;
}): Promise<{ data: z.infer<T>; usage: ClaudeUsage }> {
  let message;
  try {
    message = await getClient().beta.messages.parse(
      {
        model: options.model,
        max_tokens: options.maxTokens ?? 16_000,
        ...(supportsServerFallback(options.model)
          ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
          : {}),
        system: [{ type: "text", text: options.system, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: options.content }],
        output_config: { effort: options.effort, format: zodOutputFormat(options.schema) },
      },
      options.timeoutMs ? { timeout: options.timeoutMs } : undefined,
    );
  } catch (error) {
    throw toApiError(error);
  }

  if (message.stop_reason === "refusal") {
    throw new ApiError(422, "AI_REFUSED", "La IA no quiso procesar esto. Intenta con otra foto o petición.");
  }
  if (message.stop_reason === "max_tokens" || message.parsed_output == null) {
    throw new ApiError(502, "AI_BAD_OUTPUT", "La respuesta de la IA llegó incompleta. Intenta de nuevo.");
  }

  const usage = message.usage;
  const inputTokens = usage.input_tokens;
  const outputTokens = usage.output_tokens;
  const cacheReadTokens = usage.cache_read_input_tokens ?? 0;
  const cacheWriteTokens = usage.cache_creation_input_tokens ?? 0;
  const prices = PRICES_BY_MODEL[options.model];
  const estimatedUSD = prices
    ? (inputTokens * prices.input +
        outputTokens * prices.output +
        cacheWriteTokens * prices.cacheWrite +
        cacheReadTokens * prices.cacheRead) /
      1_000_000
    : null;

  return {
    data: message.parsed_output as z.infer<T>,
    usage: { model: message.model, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, estimatedUSD },
  };
}
