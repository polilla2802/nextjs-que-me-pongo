import "server-only";
import type { OutfitsRequest, OutfitsResponse } from "@/lib/schemas/api";
import { GARMENT_TYPES } from "@/lib/schemas/enums";
import { aiOutfitsSchema } from "@/lib/schemas/outfit";
import { CLAUDE_SUGGEST_MODEL, parseWithClaude } from "./anthropic";
import { ApiError } from "./http";
import { sanitizeOutfits } from "./outfit-validation";
import { formatProfileAndCatalog, formatRequest, OUTFITS_SYSTEM, type CatalogEntry } from "./prompts/outfits";

/** Ids cortos ("p1", "p2"…) en orden estable por id: menos tokens, menos errores y caché estable. */
export function buildCatalogEntries(catalog: OutfitsRequest["catalog"]): CatalogEntry[] {
  return [...catalog]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((item, index) => ({ alias: `p${index + 1}`, item, category: GARMENT_TYPES[item.type] }));
}

/** Arma hasta 3 outfits con la ropa de la persona (Claude Sonnet, solo texto: sin fotos). */
export async function suggestOutfits(input: OutfitsRequest): Promise<OutfitsResponse> {
  const entries = buildCatalogEntries(input.catalog);
  const hasBase =
    entries.some((entry) => entry.category === "onepiece") ||
    (entries.some((entry) => entry.category === "top") && entries.some((entry) => entry.category === "bottom"));
  if (!hasBase) {
    throw new ApiError(
      400,
      "BAD_REQUEST",
      "Para armar un outfit necesitas al menos una prenda de arriba y una de abajo (o un vestido u overol).",
    );
  }

  const byAlias = new Map(entries.map((entry) => [entry.alias, entry]));
  const byId = new Map(entries.map((entry) => [entry.item.id, entry]));
  const pick = (ids: ReadonlyArray<string>) =>
    [...new Set(ids)].map((id) => byId.get(id)).filter((entry): entry is CatalogEntry => entry != null);
  const locked = pick(input.lockedIds);
  const avoid = pick(input.avoidIds).filter((entry) => !locked.includes(entry));
  const previous = input.previous.map((ids) => pick(ids)).filter((outfit) => outfit.length > 0);

  const { data, usage } = await parseWithClaude({
    model: CLAUDE_SUGGEST_MODEL,
    system: OUTFITS_SYSTEM,
    effort: "medium",
    schema: aiOutfitsSchema,
    timeoutMs: 55_000,
    content: [
      // Perfil y clóset casi no cambian entre generaciones: se cachean (Sonnet cachea desde 512 tokens).
      { type: "text", text: formatProfileAndCatalog(input.profile, entries), cache_control: { type: "ephemeral" } },
      {
        type: "text",
        text: formatRequest(input, {
          locked,
          avoid,
          previous: previous.map((outfit) => outfit.map((entry) => entry.alias)),
        }),
      },
    ],
  });
  console.info(
    `[claude] outfits ${usage.model} in=${usage.inputTokens} out=${usage.outputTokens} cache=${usage.cacheReadTokens}/${usage.cacheWriteTokens} ≈ US$${usage.estimatedUSD?.toFixed(4) ?? "?"}`,
  );

  const result = sanitizeOutfits(data, {
    byAlias,
    locked,
    avoidIds: new Set(avoid.map((entry) => entry.item.id)),
    previousSignatures: new Set(previous.map((outfit) => outfit.map((entry) => entry.item.id).sort().join(","))),
  });
  if (!result.outfits.length) {
    throw new ApiError(
      502,
      "AI_BAD_OUTPUT",
      result.note ?? "La cabina no pudo armar un outfit completo con tu clóset. Intenta con otra formalidad.",
    );
  }
  return { ...result, model: usage.model, estimatedUSD: usage.estimatedUSD };
}
