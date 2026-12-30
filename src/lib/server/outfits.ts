import "server-only";
import { prefilterCatalog, scoreOutfit } from "@/lib/cabina/outfit-rules";
import type { OutfitsRequest, OutfitsResponse } from "@/lib/schemas/api";
import { GARMENT_TYPES, OCCASION_LABELS } from "@/lib/schemas/enums";
import { aiOutfitsSchema } from "@/lib/schemas/outfit";
import { CLAUDE_SUGGEST_MODEL, parseWithClaude } from "./anthropic";
import { ApiError } from "./http";
import { MAX_SUGGESTED_OUTFITS, sanitizeOutfits } from "./outfit-validation";
import { formatProfileAndCatalog, formatRequest, OUTFITS_SYSTEM, type CatalogEntry } from "./prompts/outfits";

/** Ids cortos ("p1", "p2"…) en orden estable por id: menos tokens, menos errores y caché estable. */
export function buildCatalogEntries(catalog: OutfitsRequest["catalog"]): CatalogEntry[] {
  return [...catalog]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((item, index) => ({ alias: `p${index + 1}`, item, category: GARMENT_TYPES[item.type] }));
}

/** Arma hasta 3 outfits con la ropa de la persona (Claude Sonnet, solo texto: sin fotos). */
export async function suggestOutfits(input: OutfitsRequest): Promise<OutfitsResponse> {
  // Los alias se asignan con el clóset completo y luego se filtra: así un alias siempre es la misma prenda.
  const allEntries = buildCatalogEntries(input.catalog);
  const entries = prefilterCatalog(allEntries, input, new Set(input.lockedIds));
  const hasBase =
    entries.some((entry) => entry.category === "onepiece") ||
    (entries.some((entry) => entry.category === "top") && entries.some((entry) => entry.category === "bottom"));
  if (!hasBase) {
    throw new ApiError(
      400,
      "BAD_REQUEST",
      input.occasion
        ? `Con esa formalidad y ocasión (${OCCASION_LABELS[input.occasion].toLowerCase()}) no te queda una prenda de arriba y una de abajo (o un vestido u overol). Prueba con otra formalidad u ocasión.`
        : "Para armar un outfit necesitas al menos una prenda de arriba y una de abajo (o un vestido u overol).",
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

  const sanitized = sanitizeOutfits(data, {
    byAlias,
    locked,
    avoidIds: new Set(avoid.map((entry) => entry.item.id)),
    previousSignatures: new Set(previous.map((outfit) => outfit.map((entry) => entry.item.id).sort().join(","))),
    limit: Number.POSITIVE_INFINITY,
  });
  // Capa 1: descarta los que rompen reglas duras y se queda con los de mejor puntaje (el clima y la rotación solo
  // desempatan). Si hay calzado que va, un outfit sin calzado no pasa. Si ninguno pasa, se muestran los que rompen
  // menos reglas (mejor algo que nada; la pantalla avisa que no pasan).
  const rules = { ...input, requireShoes: entries.some((entry) => entry.category === "footwear") };
  const scored = sanitized.outfits
    .map((outfit) => ({ outfit, check: scoreOutfit(outfit.items, byId, rules) }))
    .sort((a, b) => a.check.broken.length - b.check.broken.length || b.check.score - a.check.score);
  for (const { outfit, check } of scored) {
    if (!check.ok) console.info(`[rules] descartado "${outfit.title}": ${check.broken.join(", ")}`);
  }
  const passing = scored.filter(({ check }) => check.ok);
  const result = {
    ...sanitized,
    outfits: (passing.length ? passing : scored).slice(0, MAX_SUGGESTED_OUTFITS).map(({ outfit }) => outfit),
  };
  if (!result.outfits.length) {
    throw new ApiError(
      502,
      "AI_BAD_OUTPUT",
      result.note ?? "La cabina no pudo armar un outfit completo con tu clóset. Intenta con otra formalidad.",
    );
  }
  return { ...result, requireShoes: rules.requireShoes, model: usage.model, estimatedUSD: usage.estimatedUSD };
}
