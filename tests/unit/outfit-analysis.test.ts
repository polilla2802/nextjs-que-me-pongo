import { describe, expect, it } from "vitest";
import {
  analyzeOutfit,
  canAnalyze,
  currentGarmentReview,
  describeColors,
  formatGrade,
  gradeColor,
  gradeVerdict,
  inferFormality,
  joinList,
  outfitGrade,
  outfitTips,
  type OutfitContext,
} from "@/lib/cabina/analysis";
import { toAiCatalogItem } from "@/lib/cabina/catalog";
import type { Garment } from "@/lib/schemas/garment";
import { garmentFingerprint, type GarmentReview } from "@/lib/schemas/garment-review";
import { makeGarment } from "./fixtures";

const byIdOf = (...garments: Garment[]) => new Map(garments.map((garment) => [garment.id, garment]));
const context: OutfitContext = { formality: "casual", season: null, today: "2026-12-02", profile: {} };

describe("Analizar mi outfit", () => {
  const tee = makeGarment({ type: "playera", name: "Playera blanca", colorFamilies: ["blanco"] });
  const jeans = makeGarment({ type: "jeans", name: "Jeans", pattern: "mezclilla", colorFamilies: ["azul"] });
  const sneakers = makeGarment({ type: "tenis", name: "Tenis blancos", colorFamilies: ["blanco"] });

  it("solo califica outfits con base completa de prendas que existen", () => {
    const byId = byIdOf(tee, jeans);
    expect(canAnalyze({ top: tee.id, bottom: jeans.id, accessories: [] }, byId)).toBe(true);
    expect(canAnalyze({ top: tee.id, accessories: [] }, byId)).toBe(false);
    expect(canAnalyze({ top: tee.id, bottom: "borrada", accessories: [] }, byId)).toBe(false);
  });

  it("adivina la formalidad por sus prendas (sin contar accesorios)", () => {
    const shirt = makeGarment({ type: "camisa", formality: "formal" });
    const chinos = makeGarment({ type: "pantalon", formality: "semi_formal" });
    const watch = makeGarment({ type: "reloj", formality: "casual" });
    const byId = byIdOf(shirt, chinos, watch);
    expect(inferFormality({ top: shirt.id, bottom: chinos.id, accessories: [watch.id] }, byId)).toBe("semi_formal");
    expect(inferFormality({ accessories: [] }, byId)).toBe("casual");
  });

  it("un casual limpio con calzado es un 10; sin calzado baja un punto y lo sugiere", () => {
    const byId = byIdOf(tee, jeans, sneakers);
    const full = analyzeOutfit({ top: tee.id, bottom: jeans.id, footwear: sneakers.id, accessories: [] }, byId, context);
    expect(outfitGrade(full)).toBe(10);
    expect(gradeVerdict(full)).toEqual({ label: "Impecable", tone: "great" });
    expect(outfitTips(full, { top: tee.id, bottom: jeans.id, footwear: sneakers.id, accessories: [] }, byId, context)).toEqual([]);

    const items = { top: tee.id, bottom: jeans.id, accessories: [] };
    const noShoes = analyzeOutfit(items, byId, context);
    expect(outfitGrade(noShoes)).toBe(9);
    expect(outfitTips(noShoes, items, byId, context)).toContain("Agrega calzado: sube 1 punto.");
  });

  it("usar las prendas hace poco no le baja a la calificación", () => {
    const worn = makeGarment({ type: "playera", colorFamilies: ["blanco"], wornDates: ["2026-12-02"] });
    const byId = byIdOf(worn, jeans, sneakers);
    const check = analyzeOutfit({ top: worn.id, bottom: jeans.id, footwear: sneakers.id, accessories: [] }, byId, context);
    expect(check.breakdown.recentIds).toEqual([worn.id]);
    expect(outfitGrade(check)).toBe(10);
    expect(check.score).toBeLessThan(check.styleScore);
  });

  it("si rompe una regla lo dice y sugiere qué cambiar", () => {
    const blazer = makeGarment({ type: "camisa", name: "Camisa de vestir", formality: "formal", colorFamilies: ["blanco"] });
    const joggers = makeGarment({ type: "pants", name: "Pants grises", formality: "casual", colorFamilies: ["gris"] });
    const byId = byIdOf(blazer, joggers);
    const items = { top: blazer.id, bottom: joggers.id, accessories: [] };
    const check = analyzeOutfit(items, byId, context);
    expect(check.ok).toBe(false);
    expect(gradeVerdict(check).tone).toBe("broken");
    expect(outfitTips(check, items, byId, context)[0]).toBe("Cambia Camisa de vestir (formal) por algo más casual.");
  });

  it("dos estampados: dice cuáles compiten", () => {
    const plaid = makeGarment({ type: "camisa", name: "Camisa de cuadros", pattern: "cuadros" });
    const floral = makeGarment({ type: "shorts", name: "Shorts florales", pattern: "floral" });
    const byId = byIdOf(plaid, floral, sneakers);
    const items = { top: plaid.id, bottom: floral.id, footwear: sneakers.id, accessories: [] };
    const check = analyzeOutfit(items, byId, context);
    expect(outfitTips(check, items, byId, context)).toContain("Deja solo una prenda estampada: Camisa de cuadros y Shorts florales compiten.");
  });

  it("colores que chocan: sugiere cambiar una prenda de color por una neutra", () => {
    const green = makeGarment({ type: "playera", name: "Playera verde", colorFamilies: ["verde"] });
    const blue = makeGarment({ type: "shorts", name: "Shorts azules", colorFamilies: ["azul"] });
    const byId = byIdOf(green, blue, sneakers);
    const items = { top: green.id, bottom: blue.id, footwear: sneakers.id, accessories: [] };
    const check = analyzeOutfit(items, byId, context);
    expect(check.breakdown.colors.relation).toBe("choque");
    expect(describeColors(check.breakdown.colors)).toBe("Verde y azul chocan entre sí.");
    expect(outfitTips(check, items, byId, context)).toContain(
      "Cambia Playera verde o Shorts azules por una prenda neutra (negro, blanco, gris, beige o mezclilla).",
    );
  });

  it("formatos", () => {
    expect(formatGrade(8.5)).toBe("8.5");
    expect(formatGrade(10)).toBe("10");
    expect(joinList(["a"])).toBe("a");
    expect(joinList(["a", "b", "c"])).toBe("a, b y c");
    expect(joinList(["a", "b"], "o")).toBe("a o b");
  });

  it("colores de la calificación: rojo, naranja, amarillo y verde por tramos de 2.5", () => {
    expect([0, 2.4, 2.5, 4.9, 5, 7.4, 7.5, 10].map((grade) => gradeColor(grade))).toEqual([
      "red",
      "red",
      "orange",
      "orange",
      "yellow",
      "yellow",
      "green",
      "green",
    ]);
    // Cuenta el número que se ve: 7.46 se muestra como 7.5, así que va en verde.
    expect(formatGrade(7.46)).toBe("7.5");
    expect(gradeColor(7.46)).toBe("green");
    // Si rompe una regla dura va en rojo aunque el número sea alto.
    expect(gradeColor(7.8, false)).toBe("red");
  });

  it("calificación del estilista de una prenda: solo si corresponde a como está ahora", () => {
    const review = { grade: 8.2, verdict: "Muy versátil", fingerprint: garmentFingerprint(toAiCatalogItem(tee)) } as GarmentReview;
    expect(currentGarmentReview({ ...tee, analysis: review })?.grade).toBe(8.2);
    expect(currentGarmentReview({ ...tee, analysis: review, name: "Playera blanca nueva" })).toBeNull();
    expect(currentGarmentReview({ ...tee, analysis: null })).toBeNull();
  });
});
