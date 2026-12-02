import { describe, expect, it } from "vitest";
import { analyzeColors, colorHarmony, HARD_RULES, prefilterCatalog, scoreOutfit } from "@/lib/cabina/outfit-rules";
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
    // 0.5 + 0.25 + 0.1 + 0.15 − 0.15 (rojo) + 0.05 (blanco) = 0.9; la rotación solo resta en `score`.
    expect(check.styleScore).toBeCloseTo(0.9);
    expect(check.score).toBeCloseTo(0.8);
  });

  it("el abrigo en verano rompe una regla y se dice cuáles estampados compiten", () => {
    const coat = entry("abrigo");
    const plaid = entry("camisa", { pattern: "cuadros" });
    const floral = entry("shorts", { pattern: "floral" });
    const check = scoreOutfit({ outerwear: coat.item.id, top: plaid.item.id, bottom: floral.item.id, accessories: [] }, mapOf(coat, plaid, floral), request);
    expect(check.broken).toEqual([HARD_RULES.prints, HARD_RULES.coat]);
    expect(check.breakdown.printedIds).toEqual([plaid.item.id, floral.item.id]);
  });
});
