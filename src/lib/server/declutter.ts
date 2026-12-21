import "server-only";
import { aiDeclutterSchema, type DeclutterRequest, type DeclutterResponse } from "@/lib/schemas/declutter";
import { CLAUDE_SUGGEST_MODEL, parseWithClaude } from "./anthropic";
import { sanitizeDeclutter } from "./declutter-validation";
import { ApiError } from "./http";
import { buildCatalogEntries } from "./outfits";
import { DECLUTTER_SYSTEM, formatDeclutterContext, formatDeclutterRequest } from "./prompts/declutter";

/** El estilista revisa las candidatas a depurar y propone reemplazos (Claude Sonnet, solo texto: sin fotos). */
export async function reviewDeclutter(input: DeclutterRequest): Promise<DeclutterResponse> {
  const entries = buildCatalogEntries(input.catalog);
  const byId = new Map(entries.map((entry) => [entry.item.id, entry]));
  const byAlias = new Map(entries.map((entry) => [entry.alias, entry]));
  const candidates = input.candidates.flatMap(({ id, signals }) => {
    const entry = byId.get(id);
    return entry ? [{ entry, signals }] : [];
  });
  if (!candidates.length) throw new ApiError(400, "BAD_REQUEST", "Las prendas a revisar no están en tu clóset.");

  const { data, usage } = await parseWithClaude({
    model: CLAUDE_SUGGEST_MODEL,
    system: DECLUTTER_SYSTEM,
    effort: "medium",
    schema: aiDeclutterSchema,
    timeoutMs: 55_000,
    content: [
      // Perfil y clóset casi no cambian entre revisiones: se cachean.
      { type: "text", text: formatDeclutterContext(input.profile, entries), cache_control: { type: "ephemeral" } },
      { type: "text", text: formatDeclutterRequest(input, candidates) },
    ],
  });
  console.info(
    `[claude] declutter ${usage.model} in=${usage.inputTokens} out=${usage.outputTokens} cache=${usage.cacheReadTokens}/${usage.cacheWriteTokens} ≈ US$${usage.estimatedUSD?.toFixed(4) ?? "?"}`,
  );

  const result = sanitizeDeclutter(data, {
    byAlias,
    candidateIds: new Set(candidates.map(({ entry }) => entry.item.id)),
    avoidColors: input.profile.avoidColors,
  });
  if (!result.items.length) {
    throw new ApiError(502, "AI_BAD_OUTPUT", "El estilista no revisó ninguna prenda. Intenta de nuevo.");
  }
  return { ...result, model: usage.model, estimatedUSD: usage.estimatedUSD };
}
