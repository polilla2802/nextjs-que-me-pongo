import { describe, expect, it } from "vitest";
import { colorHarmony, prefilterCatalog, scoreOutfit } from "@/lib/cabina/outfit-rules";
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
});
