import { describe, expect, it } from "vitest";
import {
  analyzeColors,
  colorHarmony,
  HARD_RULES,
  prefilterCatalog,
  SCORE_ADJUSTMENTS,
  scoreOutfit,
  type RuleRequest,
} from "@/lib/cabina/outfit-rules";
import type { AiWeather } from "@/lib/schemas/api";
import type { AiCatalogItem, OutfitsRequest } from "@/lib/schemas/api";
import { GARMENT_TYPES, type GarmentType } from "@/lib/schemas/enums";
import type { CatalogEntry } from "@/lib/server/prompts/outfits";

let counter = 0;
function entry(type: GarmentType, overrides: Partial<AiCatalogItem> = {}): CatalogEntry {
  counter += 1;
  const item: AiCatalogItem = {
    id: `g${counter}`,
    name: `Prenda ${counter}`,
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
    ...overrides,
  };
  return { alias: `p${counter}`, item, category: GARMENT_TYPES[type] };
}

const request: Pick<OutfitsRequest, "formality" | "season" | "today" | "profile"> = {
  formality: "casual",
  season: "verano",
  today: "2026-12-02",
  profile: { styles: [], favoriteColors: [], avoidColors: [] },
};

const mapOf = (...entries: CatalogEntry[]) => new Map(entries.map((e) => [e.item.id, e]));

describe("reglas de La Cabina", () => {
  it("prefiltro: quita fuera de temporada y formalidad opuesta, pero respeta candados", () => {
    const coat = entry("abrigo", { seasons: ["invierno"] });
    const suit = entry("saco", { formality: "formal" });
    const tee = entry("playera");
    const lockedCoat = entry("chamarra", { seasons: ["invierno"] });
    const kept = prefilterCatalog([coat, suit, tee, lockedCoat], request, new Set([lockedCoat.item.id]));
    expect(kept.map((e) => e.item.id)).toEqual([tee.item.id, lockedCoat.item.id]);
  });

  it("neutros con un color protagonista es armonía alta; tres colores que chocan, baja", () => {
    expect(colorHarmony([entry("playera", { colorFamilies: ["blanco"] }), entry("jeans", { pattern: "mezclilla", colorFamilies: ["azul"] }), entry("tenis", { colorFamilies: ["rojo"] })])).toBe(1);
    expect(colorHarmony([entry("playera", { colorFamilies: ["verde"] }), entry("pantalon", { colorFamilies: ["rosa"] }), entry("tenis", { colorFamilies: ["amarillo"] })])).toBeLessThan(0.5);
  });

  it("descarta formalidades opuestas y dos estampados", () => {
    const shirt = entry("camisa", { formality: "formal" });
    const pants = entry("pants");
    const plaid = entry("camisa", { pattern: "cuadros" });
    const floral = entry("shorts", { pattern: "floral" });
    const opposite = scoreOutfit({ top: shirt.item.id, bottom: pants.item.id, accessories: [] }, mapOf(shirt, pants), request);
    expect(opposite.ok).toBe(false);
    const prints = scoreOutfit({ top: plaid.item.id, bottom: floral.item.id, accessories: [] }, mapOf(plaid, floral), request);
    expect(prints.broken).toContain("más de un estampado protagonista");
  });

  it("un outfit casual limpio pasa y puntúa mejor con calzado", () => {
    const tee = entry("playera", { colorFamilies: ["blanco"] });
    const jeans = entry("jeans", { pattern: "mezclilla", colorFamilies: ["azul"] });
    const shoes = entry("tenis", { colorFamilies: ["blanco"] });
    const withShoes = scoreOutfit({ top: tee.item.id, bottom: jeans.item.id, footwear: shoes.item.id, accessories: [] }, mapOf(tee, jeans, shoes), request);
    const without = scoreOutfit({ top: tee.item.id, bottom: jeans.item.id, accessories: [] }, mapOf(tee, jeans), request);
    expect(withShoes.ok).toBe(true);
    expect(withShoes.score).toBeGreaterThan(without.score);
  });

  it("el calzado también se filtra por formalidad; los accesorios no", () => {
    const sneakers = entry("tenis");
    const watch = entry("reloj");
    const kept = prefilterCatalog([sneakers, watch], { formality: "formal", season: null }, new Set());
    expect(kept.map((e) => e.item.id)).toEqual([watch.item.id]);
  });

  it("dice cómo se llevan los colores protagonistas", () => {
    expect(analyzeColors([entry("playera", { colorFamilies: ["negro"] })]).relation).toBe("neutros");
    expect(analyzeColors([entry("playera", { colorFamilies: ["rojo"] })])).toMatchObject({ relation: "un_color", accents: ["rojo"], harmony: 1 });
    expect(analyzeColors([entry("playera", { colorFamilies: ["azul"] }), entry("shorts", { colorFamilies: ["naranja"] })]).relation).toBe("complementarios");
    expect(analyzeColors([entry("playera", { colorFamilies: ["verde"] }), entry("shorts", { colorFamilies: ["azul"] })]).relation).toBe("choque");
  });

  it("desglosa el puntaje: la calificación del outfit no baja por la rotación", () => {
    const tee = entry("playera", { colorFamilies: ["rojo"], lastWorn: "2026-12-01" });
    const jeans = entry("jeans", { pattern: "mezclilla", colorFamilies: ["azul"] });
    const shoes = entry("tenis", { colorFamilies: ["blanco"] });
    const check = scoreOutfit(
      { top: tee.item.id, bottom: jeans.item.id, footwear: shoes.item.id, accessories: [] },
      mapOf(tee, jeans, shoes),
      { ...request, profile: { favoriteColors: ["blanco"], avoidColors: ["rojo"] } },
    );
    expect(check.breakdown).toMatchObject({
      hasShoes: true,
      formalityFit: 1,
      avoidedIds: [tee.item.id],
      favoriteIds: [shoes.item.id],
      recentIds: [tee.item.id],
      printedIds: [],
    });
    // Sin ocasión ni cortes, las demás partes se reparten su peso (suman 0.8):
    // (0.33 colores + 0.2 formalidad + 0.12 calzado + 0.08 interés + 0.07 × 0.85 estado) / 0.8 = 0.9869,
    // − 0.15 (rojo) + 0.05 (blanco) = 0.8869. La rotación solo resta en `score`, y poco: desempata.
    expect(check.styleScore).toBeCloseTo(0.8869, 3);
    expect(check.score).toBeCloseTo(0.8669, 3);
    expect(check.breakdown.parts.occasion).toBeNull();
    expect(check.breakdown.maxPoints.colors).toBeCloseTo(4.125);
  });

  it("el abrigo en verano rompe una regla y se dice cuáles estampados compiten", () => {
    const coat = entry("abrigo");
    const plaid = entry("camisa", { pattern: "cuadros" });
    const floral = entry("shorts", { pattern: "floral" });
    const check = scoreOutfit({ outerwear: coat.item.id, top: plaid.item.id, bottom: floral.item.id, accessories: [] }, mapOf(coat, plaid, floral), request);
    expect(check.broken).toEqual([HARD_RULES.prints, HARD_RULES.coat]);
    expect(check.breakdown.printedIds).toEqual([plaid.item.id, floral.item.id]);
  });

  describe("ocasión", () => {
    it("el prefiltro quita lo que no va con la ocasión (los accesorios y los candados se quedan)", () => {
      const tee = entry("playera");
      const shorts = entry("shorts");
      const cap = entry("gorra");
      const lockedSandals = entry("sandalias");
      const watch = entry("reloj");
      const kept = prefilterCatalog([tee, shorts, cap, lockedSandals, watch], { ...request, occasion: "trabajo" }, new Set([lockedSandals.item.id]));
      expect(kept.map((e) => e.item.id)).toEqual([tee.item.id, lockedSandals.item.id, watch.item.id]);
    });

    it("una prenda prohibida rompe una regla dura; una que no luce solo resta", () => {
      const tee = entry("playera", { colorFamilies: ["blanco"] });
      const hoodie = entry("sudadera", { colorFamilies: ["gris"] });
      const jeans = entry("jeans", { pattern: "mezclilla", colorFamilies: ["azul"] });
      const joggers = entry("pants", { colorFamilies: ["gris"] });
      const shoes = entry("tenis", { colorFamilies: ["blanco"] });
      const byId = mapOf(tee, hoodie, jeans, joggers, shoes);
      const date = { ...request, occasion: "cita" as const };
      const banned = scoreOutfit({ top: tee.item.id, bottom: joggers.item.id, footwear: shoes.item.id, accessories: [] }, byId, date);
      expect(banned.broken).toEqual([HARD_RULES.occasion]);
      expect(banned.breakdown.occasionIds.banned).toEqual([joggers.item.id]);

      const clean = scoreOutfit({ top: tee.item.id, bottom: jeans.item.id, footwear: shoes.item.id, accessories: [] }, byId, date);
      const sloppy = scoreOutfit({ top: hoodie.item.id, bottom: jeans.item.id, footwear: shoes.item.id, accessories: [] }, byId, date);
      expect(sloppy.ok).toBe(true);
      expect(sloppy.breakdown.occasionIds.discouraged).toEqual([hoodie.item.id]);
      // La sudadera no suma en la parte de ocasión y además resta 1 punto aparte.
      expect(clean.styleScore - sloppy.styleScore).toBeGreaterThan(SCORE_ADJUSTMENTS.discouraged);
    });

    it("suman más las prendas etiquetadas para la ocasión que las pensadas para otras", () => {
      const shirt = entry("camisa", { formality: "semi_formal", colorFamilies: ["blanco"], occasions: ["trabajo"] });
      const partyShirt = entry("camisa", { formality: "semi_formal", colorFamilies: ["blanco"], occasions: ["fiesta"] });
      const chinos = entry("pantalon", { formality: "semi_formal", colorFamilies: ["azul_marino"], occasions: ["trabajo"] });
      const loafers = entry("mocasines", { formality: "semi_formal", colorFamilies: ["marron"], occasions: ["trabajo"] });
      const byId = mapOf(shirt, partyShirt, chinos, loafers);
      const work: RuleRequest = { ...request, formality: "semi_formal", season: null, occasion: "trabajo" };
      const tagged = scoreOutfit({ top: shirt.item.id, bottom: chinos.item.id, footwear: loafers.item.id, accessories: [] }, byId, work);
      const other = scoreOutfit({ top: partyShirt.item.id, bottom: chinos.item.id, footwear: loafers.item.id, accessories: [] }, byId, work);
      expect(tagged.breakdown.parts.occasion).toBe(1);
      expect(other.breakdown.parts.occasion).toBeCloseTo((0.5 + 1 + 1) / 3);
      expect(tagged.styleScore).toBeGreaterThan(other.styleScore);
    });
  });

  describe("verse lo mejor posible", () => {
    const fit = (type: Parameters<typeof entry>[0], overrides: Partial<AiCatalogItem> = {}) => entry(type, overrides);

    it("el 10 cuesta: un outfit plano saca menos que uno con contraste, y uno con un color, más", () => {
      const blackTee = fit("playera", { colorFamilies: ["negro"] });
      const whiteTee = fit("playera", { colorFamilies: ["blanco"] });
      const redTee = fit("playera", { colorFamilies: ["rojo"] });
      const blackJeans = fit("jeans", { colorFamilies: ["negro"] });
      const shoes = fit("tenis", { colorFamilies: ["negro"] });
      const byId = mapOf(blackTee, whiteTee, redTee, blackJeans, shoes);
      const outfit = (top: CatalogEntry) => scoreOutfit({ top: top.item.id, bottom: blackJeans.item.id, footwear: shoes.item.id, accessories: [] }, byId, request);
      const flat = outfit(blackTee);
      const contrast = outfit(whiteTee);
      const accent = outfit(redTee);
      expect(flat.breakdown.interest.kind).toBe("plano");
      expect(contrast.breakdown.interest.kind).toBe("contraste");
      expect(accent.breakdown.interest.kind).toBe("color");
      expect(flat.styleScore).toBeLessThan(contrast.styleScore);
      expect(contrast.styleScore).toBeLessThan(accent.styleScore);
      expect(flat.styleScore).toBeLessThan(0.95);
    });

    it("lo tonal es elegante en formal, pero una fiesta pide un detalle que destaque", () => {
      const shirt = fit("camisa", { formality: "formal", colorFamilies: ["negro"] });
      const pants = fit("pantalon", { formality: "formal", colorFamilies: ["negro"] });
      const shoes = fit("zapatos", { formality: "formal", colorFamilies: ["negro"] });
      const byId = mapOf(shirt, pants, shoes);
      const items = { top: shirt.item.id, bottom: pants.item.id, footwear: shoes.item.id, accessories: [] };
      const formal = scoreOutfit(items, byId, { ...request, formality: "formal", season: null });
      const party = scoreOutfit(items, byId, { ...request, formality: "formal", season: null, occasion: "fiesta" });
      expect(formal.breakdown.interest.kind).toBe("tonal_elegante");
      expect(party.breakdown.interest.kind).toBe("sin_detalle");
    });

    it("proporción: holgado arriba y abajo resta, salvo que te guste así", () => {
      const baggyTee = fit("playera", { colorFamilies: ["blanco"], fit: "holgado" });
      const slimTee = fit("playera", { colorFamilies: ["blanco"], fit: "ajustado" });
      const baggyJeans = fit("jeans", { pattern: "mezclilla", colorFamilies: ["azul"], fit: "holgado" });
      const byId = mapOf(baggyTee, slimTee, baggyJeans);
      const baggy = scoreOutfit({ top: baggyTee.item.id, bottom: baggyJeans.item.id, accessories: [] }, byId, request);
      const balanced = scoreOutfit({ top: slimTee.item.id, bottom: baggyJeans.item.id, accessories: [] }, byId, request);
      const likesBaggy = scoreOutfit({ top: baggyTee.item.id, bottom: baggyJeans.item.id, accessories: [] }, byId, {
        ...request,
        profile: { ...request.profile, fitPreference: "holgado" },
      });
      expect(baggy.breakdown.proportion).toBe("todo_holgado");
      expect(balanced.breakdown.proportion).toBe("equilibrada");
      expect(baggy.styleScore).toBeLessThan(balanced.styleScore);
      expect(baggy.styleScore).toBeLessThan(likesBaggy.styleScore);
    });

    it("La Cabina exige calzado si hay uno que va", () => {
      const tee = fit("playera", { colorFamilies: ["blanco"] });
      const jeans = fit("jeans", { pattern: "mezclilla", colorFamilies: ["azul"] });
      const items = { top: tee.item.id, bottom: jeans.item.id, accessories: [] };
      expect(scoreOutfit(items, mapOf(tee, jeans), request).ok).toBe(true);
      expect(scoreOutfit(items, mapOf(tee, jeans), { ...request, requireShoes: true }).broken).toEqual([HARD_RULES.shoes]);
    });

    it("un color que favorece el subtono cerca de la cara suma un poco", () => {
      const orange = fit("playera", { colorFamilies: ["naranja"] });
      const jeans = fit("jeans", { pattern: "mezclilla", colorFamilies: ["azul"] });
      const byId = mapOf(orange, jeans);
      const items = { top: orange.item.id, bottom: jeans.item.id, accessories: [] };
      const warm = scoreOutfit(items, byId, { ...request, profile: { ...request.profile, undertone: "calido" } });
      const cool = scoreOutfit(items, byId, { ...request, profile: { ...request.profile, undertone: "frio" } });
      expect(warm.breakdown.flatteringIds).toEqual([orange.item.id]);
      expect(cool.breakdown.flatteringIds).toEqual([]);
      expect(warm.styleScore - cool.styleScore).toBeCloseTo(SCORE_ADJUSTMENTS.undertone);
    });

    it("el clima y la rotación no cambian la calificación: solo desempatan al elegir", () => {
      const tee = fit("playera", { colorFamilies: ["blanco"], lastWorn: "2026-12-01" });
      const shorts = fit("shorts", { colorFamilies: ["beige"] });
      const sandals = fit("sandalias", { colorFamilies: ["marron"] });
      const byId = mapOf(tee, shorts, sandals);
      const items = { top: tee.item.id, bottom: shorts.item.id, footwear: sandals.item.id, accessories: [] };
      const rainy: AiWeather = {
        date: "2026-12-02",
        code: 61,
        tempMinC: 14,
        tempMaxC: 20,
        feelsMinC: 13,
        feelsMaxC: 19,
        rainChance: 80,
        rainMm: 6,
        windKmh: 10,
        uvIndex: 2,
      };
      const dry = scoreOutfit(items, byId, request);
      const wet = scoreOutfit(items, byId, { ...request, weather: rainy });
      expect(wet.breakdown.weatherIssues).toEqual([{ kind: "lluvia", id: sandals.item.id }]);
      expect(wet.styleScore).toBe(dry.styleScore);
      expect(dry.styleScore - dry.score).toBeCloseTo(SCORE_ADJUSTMENTS.recent);
      expect(wet.score).toBeCloseTo(dry.score - SCORE_ADJUSTMENTS.weather);
    });

    it("con frío avisa si falta una capa y si van shorts", () => {
      const tee = fit("playera", { colorFamilies: ["blanco"] });
      const shorts = fit("shorts", { colorFamilies: ["beige"] });
      const cold: AiWeather = {
        date: "2026-12-02",
        code: 0,
        tempMinC: 4,
        tempMaxC: 14,
        feelsMinC: 2,
        feelsMaxC: 12,
        rainChance: 0,
        rainMm: 0,
        windKmh: 5,
        uvIndex: 3,
      };
      const check = scoreOutfit({ top: tee.item.id, bottom: shorts.item.id, accessories: [] }, mapOf(tee, shorts), { ...request, weather: cold });
      expect(check.breakdown.weatherIssues).toEqual([
        { kind: "frio", id: shorts.item.id },
        { kind: "sin_capa", id: null },
      ]);
    });
  });
});
