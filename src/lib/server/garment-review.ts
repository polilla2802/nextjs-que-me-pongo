import "server-only";
import { outfitGrade, reviewGradeRange } from "@/lib/cabina/analysis";
import { scoreGarment, type GarmentCheck } from "@/lib/cabina/garment-rules";
import { scoreOutfit } from "@/lib/cabina/outfit-rules";
import type { GarmentReviewRequest, GarmentReviewResponse } from "@/lib/schemas/api";
import type { GarmentCategory } from "@/lib/schemas/enums";
import { RULES_VERSION } from "@/lib/schemas/rules-version";
import {
  aiGarmentReviewSchema,
  garmentFingerprint,
  type AiGarmentReview,
  type GarmentCombo,
  type GarmentReviewData,
} from "@/lib/schemas/garment-review";
import {
  EMPTY_OUTFIT,
  hasOutfitBase,
  outfitContains,
  outfitGarmentIds,
  outfitSignature,
  placeInOutfit,
  type OutfitItems,
} from "@/lib/schemas/outfit";
import { CLAUDE_ANALYSIS_MODEL, parseWithClaude, type ClaudeUsage } from "./anthropic";
import { ApiError } from "./http";
import { replaceAliases } from "./outfit-validation";
import { buildCatalogEntries } from "./outfits";
import { formatGarmentReviewRequest, GARMENT_REVIEW_SYSTEM } from "./prompts/garment-review";
import { formatProfileAndCatalog, type CatalogEntry } from "./prompts/outfits";

const LIMITS = { whyItWorks: 4, features: 5, useCases: 4, combos: 3, tips: 3 } as const;

/** ¿Poner una prenda de esta categoría sacaría del outfit a otra que ya está? (una pieza contra arriba + abajo). */
function slotTaken(items: OutfitItems, category: GarmentCategory): boolean {
  if (category === "accessory") return false;
  if (category === "onepiece") return Boolean(items.onepiece || items.top || items.bottom);
  if (category === "top" || category === "bottom") return Boolean(items[category] || items.onepiece);
  return Boolean(items[category]);
}

/**
 * Arma un outfit recomendado: la prenda analizada más las que propuso Claude, cada una en su lugar sin
 * desplazar a otra y sin las que están en la lavandería. Se descarta si no queda completo o si rompe una regla dura
 * (para la formalidad de la prenda).
 */
export function buildCombo(
  target: CatalogEntry,
  aliases: ReadonlyArray<string>,
  ctx: {
    byAlias: ReadonlyMap<string, CatalogEntry>;
    byId: ReadonlyMap<string, CatalogEntry>;
    profile: GarmentReviewRequest["profile"];
    today: string;
    /** Ids de las prendas en la lavandería. */
    unavailable?: ReadonlySet<string>;
  },
): { items: OutfitItems; rulesGrade: number } | null {
  let items = placeInOutfit(EMPTY_OUTFIT, { id: target.item.id, category: target.category });
  for (const alias of aliases) {
    const entry = ctx.byAlias.get(alias.trim().toLowerCase());
    if (!entry || ctx.unavailable?.has(entry.item.id) || outfitContains(items, entry.item.id) || slotTaken(items, entry.category)) {
      continue;
    }
    items = placeInOutfit(items, { id: entry.item.id, category: entry.category });
  }
  if (!hasOutfitBase(items) || outfitGarmentIds(items).length < 2) return null;
  const check = scoreOutfit(items, ctx.byId, {
    formality: target.item.formality,
    season: null,
    today: ctx.today,
    profile: ctx.profile,
  });
  return check.ok ? { items, rulesGrade: outfitGrade(check) } : null;
}

/**
 * Deja lista la respuesta de Claude: calificación dentro del rango de las reglas, listas recortadas y sin
 * repetir, ids cortos cambiados por nombres y solo los outfits completos que cumplen las reglas.
 */
export function normalizeGarmentReview(
  raw: AiGarmentReview,
  ctx: {
    target: CatalogEntry;
    check: GarmentCheck;
    byAlias: ReadonlyMap<string, CatalogEntry>;
    byId: ReadonlyMap<string, CatalogEntry>;
    request: Pick<GarmentReviewRequest, "profile" | "today">;
    usage: Pick<ClaudeUsage, "model" | "estimatedUSD">;
    unavailable?: ReadonlySet<string>;
  },
): GarmentReviewData {
  const rulesGrade = Math.round(ctx.check.score * 100) / 10;
  const range = reviewGradeRange(rulesGrade, true);
  const proposed = Number.isFinite(raw.grade) ? raw.grade : rulesGrade;
  const text = (value: string, max: number) => replaceAliases(value, ctx.byAlias).trim().replace(/\s+/g, " ").slice(0, max);
  const list = (values: ReadonlyArray<string>, max: number) =>
    [...new Set(values.map((value) => text(value, 240)).filter(Boolean))].slice(0, max);

  const combos: GarmentCombo[] = [];
  const seen = new Set<string>();
  for (const combo of raw.combos) {
    const built = buildCombo(ctx.target, combo.pieces, { ...ctx, profile: ctx.request.profile, today: ctx.request.today });
    if (!built) continue;
    const signature = outfitSignature(built.items);
    if (seen.has(signature)) continue;
    seen.add(signature);
    combos.push({ title: text(combo.title, 60) || "Outfit", reason: text(combo.reason, 240), ...built });
    if (combos.length >= LIMITS.combos) break;
  }

  return {
    grade: Math.round(Math.min(range.max, Math.max(range.min, proposed)) * 10) / 10,
    verdict: text(raw.verdict, 60),
    description: text(raw.description, 700),
    whyItWorks: list(raw.whyItWorks, LIMITS.whyItWorks),
    features: list(raw.features, LIMITS.features),
    occasions: [...new Set(raw.occasions)],
    useCases: list(raw.useCases, LIMITS.useCases),
    combos,
    tips: list(raw.tips, LIMITS.tips),
    rulesGrade,
    fingerprint: garmentFingerprint(ctx.target.item),
    rulesVersion: RULES_VERSION,
    model: ctx.usage.model,
    estimatedUSD: ctx.usage.estimatedUSD,
  };
}

/**
 * El estilista con una prenda: la califica con las reglas de moda (calculadas aquí, frente a todo su clóset)
 * y Claude explica por qué le favorece, para qué sirve y con qué combinarla. Solo texto: fichas, no fotos.
 */
export async function reviewGarment(input: GarmentReviewRequest): Promise<GarmentReviewResponse> {
  const entries = buildCatalogEntries(input.catalog);
  const target = entries.find((entry) => entry.item.id === input.garmentId);
  if (!target) throw new ApiError(400, "BAD_REQUEST", "La prenda no está en tu clóset.");
  const byId = new Map(entries.map((entry) => [entry.item.id, entry]));
  const byAlias = new Map(entries.map((entry) => [entry.alias, entry]));
  // Las de la lavandería cuentan para la calificación, pero no van en los outfits (la analizada sí, aunque esté ahí).
  const unavailable = new Set((input.unavailableIds ?? []).filter((id) => id !== target.item.id && byId.has(id)));

  const check = scoreGarment(target, entries, input.profile);
  const rulesGrade = Math.round(check.score * 100) / 10;
  const { data, usage } = await parseWithClaude({
    model: CLAUDE_ANALYSIS_MODEL,
    system: GARMENT_REVIEW_SYSTEM,
    effort: "medium",
    schema: aiGarmentReviewSchema,
    timeoutMs: 55_000,
    content: [
      // Perfil y clóset casi no cambian entre análisis: se cachean.
      { type: "text", text: formatProfileAndCatalog(input.profile, entries), cache_control: { type: "ephemeral" } },
      {
        type: "text",
        text: formatGarmentReviewRequest(
          target,
          check,
          byId,
          { grade: rulesGrade, range: reviewGradeRange(rulesGrade, true) },
          input.today,
          unavailable,
        ),
      },
    ],
  });
  console.info(
    `[claude] garment-review ${usage.model} in=${usage.inputTokens} out=${usage.outputTokens} cache=${usage.cacheReadTokens}/${usage.cacheWriteTokens} ≈ US$${usage.estimatedUSD?.toFixed(4) ?? "?"}`,
  );

  return { review: normalizeGarmentReview(data, { target, check, byAlias, byId, request: input, usage, unavailable }) };
}
