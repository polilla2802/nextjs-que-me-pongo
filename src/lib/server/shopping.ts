import "server-only";
import { aiShoppingSchema, type ShoppingRequest, type ShoppingResponse } from "@/lib/schemas/shopping";
import { CLAUDE_SUGGEST_MODEL, parseWithClaude } from "./anthropic";
import { ApiError } from "./http";
import { buildCatalogEntries } from "./outfits";
import { formatShoppingContext, formatShoppingRequest, SHOPPING_SYSTEM } from "./prompts/shopping";
import { sanitizeShopping } from "./shopping-validation";

/** Sugiere qué comprar en SHEIN con el perfil y el clóset (Claude Sonnet, solo texto: sin fotos). */
export async function suggestShopping(input: ShoppingRequest): Promise<ShoppingResponse> {
  const entries = buildCatalogEntries(input.catalog);
  const byAlias = new Map(entries.map((entry) => [entry.alias, entry]));

  const { data, usage } = await parseWithClaude({
    model: CLAUDE_SUGGEST_MODEL,
    system: SHOPPING_SYSTEM,
    effort: "medium",
    schema: aiShoppingSchema,
    timeoutMs: 55_000,
    content: [
      // Perfil y clóset casi no cambian entre listas: se cachean.
      {
        type: "text",
        text: formatShoppingContext(input.profile, input.sizes, input.maxPricePerItemMXN, entries),
        cache_control: { type: "ephemeral" },
      },
      { type: "text", text: formatShoppingRequest(input) },
    ],
  });
  console.info(
    `[claude] shopping ${usage.model} in=${usage.inputTokens} out=${usage.outputTokens} cache=${usage.cacheReadTokens}/${usage.cacheWriteTokens} ≈ US$${usage.estimatedUSD?.toFixed(4) ?? "?"}`,
  );

  const list = sanitizeShopping(data, byAlias);
  if (!list.suggestions.length) {
    throw new ApiError(502, "AI_BAD_OUTPUT", "La IA no armó ninguna sugerencia. Intenta de nuevo o cambia lo que buscas.");
  }
  return { ...list, model: usage.model, estimatedUSD: usage.estimatedUSD };
}
