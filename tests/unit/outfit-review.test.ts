import { describe, expect, it } from "vitest";
import { currentReview, outfitGrade, reviewGradeRange } from "@/lib/cabina/analysis";
import { toReviewCatalog } from "@/lib/cabina/catalog";
import { HARD_RULES, scoreOutfit } from "@/lib/cabina/outfit-rules";
import type { AiCatalogItem, OutfitReviewRequest } from "@/lib/schemas/api";
import { parseSavedOutfit, reviewMatches, reviewMismatch, type AiOutfitReview, type OutfitItems } from "@/lib/schemas/outfit";
import { RULES_VERSION } from "@/lib/schemas/rules-version";
import { normalizeReview, reviewOutfit } from "@/lib/server/outfit-review";
import { buildCatalogEntries } from "@/lib/server/outfits";
import { formatReviewRequest } from "@/lib/server/prompts/outfit-review";
import { makeGarment } from "./fixtures";

function item(id: string, type: AiCatalogItem["type"], name: string, extra: Partial<AiCatalogItem> = {}): AiCatalogItem {
  return {
    id,
    name,
    type,
    formality: "casual",
    seasons: [],
    colors: [],
    colorFamilies: ["negro"],
    pattern: "liso",
    printPlacement: "ninguno",
    fit: null,
    material: null,
    occasions: [],
    styles: [],
    description: "",
    condition: null,
    conditionScore: null,
    favorite: false,
    timesWorn: 0,
    lastWorn: null,
    ...extra,
  };
}

const catalog: AiCatalogItem[] = [
  item("a-tee", "playera", "Playera blanca", { colorFamilies: ["blanco"] }),
  item("b-jeans", "jeans", "Jeans oscuros", { pattern: "mezclilla", colorFamilies: ["azul"] }),
  item("c-plaid", "camisa", "Camisa de cuadros", { pattern: "cuadros" }),
  item("d-floral", "shorts", "Shorts florales", { pattern: "floral" }),
  item("e-shoes", "tenis", "Tenis blancos", { colorFamilies: ["blanco"] }),
];

const request: OutfitReviewRequest = {
  items: { top: "a-tee", bottom: "b-jeans", footwear: "e-shoes", accessories: [] },
  formality: "casual",
  season: null,
  occasion: "diario",
  today: "2026-12-02",
  profile: { styles: [], favoriteColors: [], avoidColors: [] },
  catalog,
};

const raw: AiOutfitReview = {
  grade: 9.7,
  verdict: "  Básico que nunca falla ",
  description: "La playera p1 con los jeans p2 es un clásico.",
  whyItWorks: ["Paleta neutra", "Paleta neutra", "  ", "Calzado limpio"],
  features: ["Neutros", "Casual", "Mezclilla", "Siluetas rectas", "Cómodo", "Sobra"],
  occasions: ["diario", "viaje", "diario"],
  useCases: ["Ir por un café"],
  improvements: ["Suma una chamarra de mezclilla", "Arremanga la playera", "Cinturón café", "Otra más"],
};

function context(items: OutfitItems) {
  const entries = buildCatalogEntries(catalog);
  const byId = new Map(entries.map((entry) => [entry.item.id, entry]));
  return {
    check: scoreOutfit(items, byId, request),
    items,
    request,
    byAlias: new Map(entries.map((entry) => [entry.alias, entry])),
    usage: { model: "claude-sonnet-5-5", estimatedUSD: 0.02 },
    byId,
  };
}

describe("rango de calificación del estilista", () => {
  it("puede bajar 2 puntos o subir 1 respecto a las reglas, sin pasar de 0 a 10", () => {
    expect(reviewGradeRange(9.5, true)).toEqual({ min: 7.5, max: 10 });
    expect(reviewGradeRange(7, true)).toEqual({ min: 5, max: 8 });
    expect(reviewGradeRange(1, true)).toEqual({ min: 0, max: 2 });
  });

  it("si rompe una regla dura no pasa de 5.9", () => {
    expect(reviewGradeRange(8.8, false)).toEqual({ min: 4.8, max: 5.9 });
    expect(reviewGradeRange(3, false)).toEqual({ min: 0, max: 5.9 });
  });
});

describe("respuesta del estilista", () => {
  it("ajusta la calificación al rango, recorta listas, quita repetidos y cambia los ids por nombres", () => {
    const items = request.items as OutfitItems;
    const review = normalizeReview({ ...raw, grade: 3 }, context(items));
    const rulesGrade = outfitGrade(context(items).check);
    expect(review.rulesGrade).toBe(rulesGrade);
    expect(review.grade).toBe(reviewGradeRange(rulesGrade, true).min);
    expect(review.verdict).toBe("Básico que nunca falla");
    expect(review.description).toBe("La playera Playera blanca con los jeans Jeans oscuros es un clásico.");
    expect(review.whyItWorks).toEqual(["Paleta neutra", "Calzado limpio"]);
    expect(review.features).toHaveLength(5);
    expect(review.occasions).toEqual(["diario", "viaje"]);
    expect(review.improvements).toHaveLength(3);
    expect(review).toMatchObject({
      rulesOk: true,
      formality: "casual",
      season: null,
      occasion: "diario",
      rulesVersion: RULES_VERSION,
      model: "claude-sonnet-5-5",
      estimatedUSD: 0.02,
    });
    expect(reviewMatches(review, items, "casual", null, "diario")).toBe(true);
    expect(reviewMatches(review, items, "semi_casual", null, "diario")).toBe(false);
    // Para otra ocasión (o sin ocasión) ya no corresponde: la ocasión cambia la calificación.
    expect(reviewMismatch(review, items, "casual", null, "cita")).toBe("peticion");
    expect(reviewMismatch(review, items, "casual", null, null)).toBe("peticion");
    expect(reviewMismatch({ ...review, rulesVersion: RULES_VERSION - 1 }, items, "casual", null, "diario")).toBe("reglas");
    expect(reviewMismatch(review, { ...items, footwear: undefined }, "casual", null, "diario")).toBe("prendas");
  });

  it("un outfit que rompe una regla dura no pasa de 5.9 aunque Claude diga más", () => {
    const items: OutfitItems = { top: "c-plaid", bottom: "d-floral", footwear: "e-shoes", accessories: [] };
    const review = normalizeReview({ ...raw, grade: 8 }, context(items));
    expect(review.rulesOk).toBe(false);
    expect(review.broken).toContain(HARD_RULES.prints);
    expect(review.grade).toBe(5.9);
  });

  it("el prompt lleva el outfit, la evaluación de las reglas y el rango permitido", () => {
    const items: OutfitItems = { top: "c-plaid", bottom: "d-floral", footwear: "e-shoes", accessories: [] };
    const { check, byId } = context(items);
    const text = formatReviewRequest(request, items, byId, check, { grade: outfitGrade(check), range: reviewGradeRange(outfitGrade(check), false) });
    expect(text).toContain("- Arriba: p3 (Camisa de cuadros)");
    expect(text).toContain(`rompe ${HARD_RULES.prints}`);
    expect(text).toContain("- Formalidad: Todas sus prendas son del mismo nivel (casual): van parejas. Va justo con casual.");
    expect(text).toContain("Estampados protagonistas: Camisa de cuadros, Shorts florales");
    expect(text).toMatch(/Rango permitido para tu calificación: de [\d.]+ a 5\.9/);
  });

  it("rechaza outfits sin base o con prendas que no están en el clóset (antes de llamar a Claude)", async () => {
    await expect(reviewOutfit({ ...request, items: { top: "a-tee", accessories: [] } })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(reviewOutfit({ ...request, items: { top: "a-tee", bottom: "no-existe", accessories: [] } })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(reviewOutfit({ ...request, items: { top: "b-jeans", bottom: "a-tee", accessories: [] } })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });
});

describe("análisis guardado con el outfit", () => {
  const stored = {
    grade: 8.4,
    verdict: "Muy bien",
    description: "Texto",
    whyItWorks: ["Uno", 3],
    features: [],
    occasions: ["cita", "inventada"],
    useCases: [],
    improvements: ["Algo"],
    rulesGrade: 9,
    rulesOk: true,
    broken: [],
    signature: "a,b",
    formality: "casual",
    season: null,
    model: "claude-sonnet-5-5",
    estimatedUSD: 0.02,
    analyzedAt: { toDate: () => new Date(2026, 11, 2) },
  };

  it("se lee aunque falten campos y se descarta si no dice para qué prendas era", () => {
    const outfit = parseSavedOutfit("o1", { title: "X", items: { top: "a", bottom: "b", accessories: [] }, analysis: stored });
    expect(outfit?.analysis).toMatchObject({ grade: 8.4, whyItWorks: ["Uno"], occasions: ["cita"], analyzedAt: new Date(2026, 11, 2) });
    expect(parseSavedOutfit("o1", { title: "X", items: { accessories: [] } })?.analysis).toBeNull();
    expect(parseSavedOutfit("o1", { title: "X", items: { accessories: [] }, analysis: { ...stored, signature: undefined } })?.analysis).toBeNull();
  });

  it("solo se muestra como vigente si corresponde a las prendas, la formalidad, la ocasión y las reglas actuales", () => {
    const top = makeGarment({ type: "playera" });
    const bottom = makeGarment({ type: "jeans" });
    const byId = new Map([top, bottom].map((garment) => [garment.id, garment]));
    const items = { top: top.id, bottom: bottom.id, accessories: [] };
    const signature = [top.id, bottom.id].sort().join(",");
    const analysis = parseSavedOutfit("o1", { title: "X", items, analysis: { ...stored, signature, rulesVersion: RULES_VERSION } })!.analysis;
    expect(currentReview({ analysis, items, formality: null, season: null, occasion: null }, byId)).not.toBeNull();
    expect(currentReview({ analysis, items, formality: "formal", season: null, occasion: null }, byId)).toBeNull();
    expect(currentReview({ analysis, items, formality: null, season: null, occasion: "cita" }, byId)).toBeNull();
    expect(currentReview({ analysis, items: { top: top.id, accessories: [] }, formality: null, season: null, occasion: null }, byId)).toBeNull();
    // Los análisis guardados antes de que existiera la versión de las reglas son de las primeras: quedan como de antes.
    const old = parseSavedOutfit("o1", { title: "X", items, analysis: { ...stored, signature } })!.analysis;
    expect(old?.rulesVersion).toBe(1);
    expect(old?.occasion).toBeNull();
    expect(currentReview({ analysis: old, items, formality: null, season: null, occasion: null }, byId)).toBeNull();
  });
});

describe("clóset que se manda al estilista", () => {
  it("incluye las prendas del outfit aunque estén archivadas, y no otras archivadas", () => {
    const archivedInOutfit = makeGarment({ type: "playera", archived: true });
    const archivedOther = makeGarment({ type: "camisa", archived: true });
    const active = makeGarment({ type: "jeans" });
    const ids = toReviewCatalog([archivedInOutfit, archivedOther, active], { top: archivedInOutfit.id, bottom: active.id, accessories: [] }).map(
      (entry) => entry.id,
    );
    expect(ids).toContain(archivedInOutfit.id);
    expect(ids).toContain(active.id);
    expect(ids).not.toContain(archivedOther.id);
  });
});
