import "server-only";
import { outfitGrade, reviewGradeRange } from "@/lib/cabina/analysis";
import { scoreOutfit, type RuleCheck } from "@/lib/cabina/outfit-rules";
import type { OutfitReviewRequest, OutfitReviewResponse } from "@/lib/schemas/api";
import { RULES_VERSION } from "@/lib/schemas/rules-version";
import {
  aiOutfitReviewSchema,
  hasOutfitBase,
  outfitGarmentIds,
  outfitPieces,
  outfitSignature,
  type AiOutfitReview,
  type OutfitItems,
  type OutfitReviewData,
} from "@/lib/schemas/outfit";
import { CLAUDE_ANALYSIS_MODEL, parseWithClaude, type ClaudeUsage } from "./anthropic";
import { ApiError } from "./http";
import { replaceAliases } from "./outfit-validation";
import { buildCatalogEntries } from "./outfits";
import { formatReviewRequest, OUTFIT_REVIEW_SYSTEM } from "./prompts/outfit-review";
import { formatProfileAndCatalog, type CatalogEntry } from "./prompts/outfits";

/** Cuántos textos de cada lista se muestran. */
const LIMITS = { whyItWorks: 4, features: 5, useCases: 4, improvements: 3 } as const;

/**
 * Deja lista la respuesta de Claude: la calificación dentro del rango de las reglas, las listas recortadas
 * y sin repetir, y los ids cortos ("p7") cambiados por el nombre de la prenda.
 */
export function normalizeReview(
  raw: AiOutfitReview,
  ctx: {
    check: RuleCheck;
    items: OutfitItems;
    request: Pick<OutfitReviewRequest, "formality" | "season" | "occasion">;
    byAlias: ReadonlyMap<string, CatalogEntry>;
    usage: Pick<ClaudeUsage, "model" | "estimatedUSD">;
  },
): OutfitReviewData {
  const rulesGrade = outfitGrade(ctx.check);
  const range = reviewGradeRange(rulesGrade, ctx.check.ok);
  const proposed = Number.isFinite(raw.grade) ? raw.grade : rulesGrade;
  const text = (value: string, max: number) => replaceAliases(value, ctx.byAlias).trim().replace(/\s+/g, " ").slice(0, max);
  const list = (values: ReadonlyArray<string>, max: number) =>
    [...new Set(values.map((value) => text(value, 240)).filter(Boolean))].slice(0, max);
  return {
    grade: Math.round(Math.min(range.max, Math.max(range.min, proposed)) * 10) / 10,
    verdict: text(raw.verdict, 60),
    description: text(raw.description, 700),
    whyItWorks: list(raw.whyItWorks, LIMITS.whyItWorks),
    features: list(raw.features, LIMITS.features),
    occasions: [...new Set(raw.occasions)],
    useCases: list(raw.useCases, LIMITS.useCases),
    improvements: list(raw.improvements, LIMITS.improvements),
    rulesGrade,
    rulesOk: ctx.check.ok,
    broken: ctx.check.broken,
    signature: outfitSignature(ctx.items),
    formality: ctx.request.formality,
    season: ctx.request.season,
    occasion: ctx.request.occasion ?? null,
    rulesVersion: RULES_VERSION,
    model: ctx.usage.model,
    estimatedUSD: ctx.usage.estimatedUSD,
  };
}

/** Revisa que el outfit sea analizable: prendas del clóset, cada una en su lugar y con base completa. */
function validateOutfit(items: OutfitItems, byId: ReadonlyMap<string, CatalogEntry>): void {
  const ids = outfitGarmentIds(items);
  if (new Set(ids).size !== ids.length || ids.some((id) => !byId.has(id))) {
    throw new ApiError(400, "BAD_REQUEST", "El outfit tiene prendas que no están en tu clóset.");
  }
  if (outfitPieces(items).some(({ slot, id }) => byId.get(id)?.category !== slot)) {
    throw new ApiError(400, "BAD_REQUEST", "Hay una prenda en un lugar que no le corresponde.");
  }
  if (!hasOutfitBase(items)) {
    throw new ApiError(400, "BAD_REQUEST", "Para analizarlo necesita una prenda de arriba y una de abajo, o una pieza.");
  }
}

/**
 * El estilista: califica un outfit con las reglas de moda (calculadas aquí) y Claude explica por qué funciona,
 * para qué ocasiones va y cómo mejorarlo. Solo texto: usa las fichas de las prendas, no las fotos.
 */
export async function reviewOutfit(input: OutfitReviewRequest): Promise<OutfitReviewResponse> {
  const items: OutfitItems = input.items;
  const entries = buildCatalogEntries(input.catalog);
  const byId = new Map(entries.map((entry) => [entry.item.id, entry]));
  validateOutfit(items, byId);

  const check = scoreOutfit(items, byId, input);
  const rulesGrade = outfitGrade(check);
  const { data, usage } = await parseWithClaude({
    model: CLAUDE_ANALYSIS_MODEL,
    system: OUTFIT_REVIEW_SYSTEM,
    effort: "medium",
    schema: aiOutfitReviewSchema,
    timeoutMs: 55_000,
    content: [
      // Perfil y clóset casi no cambian entre análisis: se cachean.
      { type: "text", text: formatProfileAndCatalog(input.profile, entries), cache_control: { type: "ephemeral" } },
      {
        type: "text",
        text: formatReviewRequest(input, items, byId, check, { grade: rulesGrade, range: reviewGradeRange(rulesGrade, check.ok) }),
      },
    ],
  });
  console.info(
    `[claude] outfit-analysis ${usage.model} in=${usage.inputTokens} out=${usage.outputTokens} cache=${usage.cacheReadTokens}/${usage.cacheWriteTokens} ≈ US$${usage.estimatedUSD?.toFixed(4) ?? "?"}`,
  );

  const byAlias = new Map(entries.map((entry) => [entry.alias, entry]));
  return { review: normalizeReview(data, { check, items, request: input, byAlias, usage }) };
}
