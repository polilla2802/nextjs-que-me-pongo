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
import { HARD_RULES, SCORE_ADJUSTMENTS } from "@/lib/cabina/outfit-rules";
import type { Garment } from "@/lib/schemas/garment";
import { garmentFingerprint, type GarmentReview } from "@/lib/schemas/garment-review";
import { RULES_VERSION } from "@/lib/schemas/rules-version";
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

  it("la guayabera va por fuera y sola: sin saco ni corbata", () => {
    const semiFormal: OutfitContext = { ...context, formality: "semi_formal" };
    const guayabera = makeGarment({ type: "guayabera", name: "Guayabera blanca", formality: "semi_formal", colorFamilies: ["blanco"] });
    const chinos = makeGarment({ type: "pantalon", name: "Chino beige", formality: "semi_formal", colorFamilies: ["beige"] });
    const loafers = makeGarment({ type: "mocasines", name: "Mocasines cafés", formality: "semi_formal", colorFamilies: ["marron"] });
    const blazer = makeGarment({ type: "saco", name: "Saco azul marino", formality: "semi_formal", colorFamilies: ["azul_marino"] });
    const tie = makeGarment({ type: "corbata", name: "Corbata vino", formality: "formal", colorFamilies: ["vino"] });
    const byId = byIdOf(guayabera, chinos, loafers, blazer, tie);
    const tipsOf = (items: Parameters<typeof outfitTips>[1], map = byId) => outfitTips(analyzeOutfit(items, map, semiFormal), items, map, semiFormal);

    const alone = { top: guayabera.id, bottom: chinos.id, footwear: loafers.id, accessories: [] };
    expect(tipsOf(alone).join(" ")).not.toMatch(/guayabera/i);
    expect(tipsOf({ ...alone, outerwear: blazer.id, accessories: [tie.id] })[0]).toBe(
      "Quita Saco azul marino y Corbata vino: la guayabera va sin saco ni corbata (en clima cálido hace las veces del saco).",
    );

    // Holgada con un pantalón holgado: va por fuera, así que el consejo es otro pantalón (nunca fajarla).
    const loose = { ...guayabera, id: "loose", fit: "holgado" as const };
    const wide = { ...chinos, id: "wide", fit: "holgado" as const };
    expect(tipsOf({ top: loose.id, bottom: wide.id, footwear: loafers.id, accessories: [] }, byIdOf(loose, wide, loafers))).toContain(
      "Arriba y abajo van holgados: la guayabera va por fuera, así que combínala con un pantalón más recto o ajustado.",
    );
  });

  it("un casual limpio con calzado es impecable; sin calzado baja 1.4 puntos y lo sugiere", () => {
    const byId = byIdOf(tee, jeans, sneakers);
    const full = analyzeOutfit({ top: tee.id, bottom: jeans.id, footwear: sneakers.id, accessories: [] }, byId, context);
    // No llega a 10: sin estado marcado (cuenta como buen estado, no como nuevo) y el contraste suma menos que un color.
    expect(outfitGrade(full)).toBe(9.5);
    expect(gradeVerdict(full)).toEqual({ label: "Impecable", tone: "great" });
    expect(outfitTips(full, { top: tee.id, bottom: jeans.id, footwear: sneakers.id, accessories: [] }, byId, context)).toEqual([]);

    const items = { top: tee.id, bottom: jeans.id, accessories: [] };
    const noShoes = analyzeOutfit(items, byId, context);
    expect(outfitGrade(noShoes)).toBe(8.1);
    expect(outfitTips(noShoes, items, byId, context)).toContain("Agrega calzado: sube 1.4 puntos.");
    // En La Cabina, con calzado disponible, sin calzado rompe una regla dura.
    const cabina = analyzeOutfit(items, byId, { ...context, requireShoes: true });
    expect(cabina.broken).toEqual([HARD_RULES.shoes]);
    expect(outfitTips(cabina, items, byId, context)[0]).toBe("Agrega calzado: La Cabina no deja un outfit sin zapatos si tienes unos que van.");
  });

  it("la formalidad pedida no le baja: el mismo casual califica igual si lo pides como semi casual", () => {
    const byId = byIdOf(tee, jeans, sneakers);
    const items = { top: tee.id, bottom: jeans.id, footwear: sneakers.id, accessories: [] };
    expect(outfitGrade(analyzeOutfit(items, byId, { ...context, formality: "semi_casual" }))).toBe(
      outfitGrade(analyzeOutfit(items, byId, context)),
    );
  });

  it("usar las prendas hace poco no le baja a la calificación", () => {
    const worn = makeGarment({ type: "playera", colorFamilies: ["blanco"], wornDates: ["2026-12-02"] });
    const byId = byIdOf(worn, jeans, sneakers);
    const check = analyzeOutfit({ top: worn.id, bottom: jeans.id, footwear: sneakers.id, accessories: [] }, byId, context);
    expect(check.breakdown.recentIds).toEqual([worn.id]);
    expect(outfitGrade(check)).toBe(9.5);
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
    expect(outfitTips(check, items, byId, context)).toContain(
      "Deja solo una prenda principal estampada: Camisa de cuadros y Shorts florales compiten.",
    );
  });

  it("una gorra estampada con una playera estampada: resta poco y sugiere la gorra lisa", () => {
    const graphic = makeGarment({ type: "playera", name: "Playera con gráfico", pattern: "grafico", colorFamilies: ["negro"] });
    const cap = makeGarment({ type: "gorra", name: "Gorra con logo", pattern: "grafico", colorFamilies: ["negro"] });
    const byId = byIdOf(graphic, cap, jeans, sneakers);
    const items = { headwear: cap.id, top: graphic.id, bottom: jeans.id, footwear: sneakers.id, accessories: [] };
    const check = analyzeOutfit(items, byId, context);
    expect(check.ok).toBe(true);
    expect(outfitTips(check, items, byId, context)).toContain(
      "Gorra con logo también lleva estampado y compite con Playera con gráfico: en liso se vería más limpio (resta 0.5 puntos cada uno).",
    );
  });

  it("azul y morado armonizan; una tríada se vale, pero sugiere cambiar una prenda de color por una neutra", () => {
    const purple = makeGarment({ type: "playera", name: "Playera morada", colorFamilies: ["morado"] });
    const blue = makeGarment({ type: "shorts", name: "Shorts azules", colorFamilies: ["azul"] });
    const red = makeGarment({ type: "playera", name: "Playera roja", colorFamilies: ["rojo"] });
    const yellow = makeGarment({ type: "shorts", name: "Shorts amarillos", colorFamilies: ["amarillo"] });
    const byId = byIdOf(purple, blue, red, yellow, sneakers);

    const analogous = { top: purple.id, bottom: blue.id, footwear: sneakers.id, accessories: [] };
    const harmonious = analyzeOutfit(analogous, byId, context);
    expect(harmonious.breakdown.colors.relation).toBe("analogos");
    expect(describeColors(harmonious.breakdown.colors)).toBe("Morado y azul son vecinos en el círculo cromático: armonizan.");
    expect(outfitTips(harmonious, analogous, byId, context).some((tip) => tip.includes("neutra"))).toBe(false);

    const triad = { top: red.id, bottom: yellow.id, footwear: sneakers.id, accessories: [] };
    const bold = analyzeOutfit(triad, byId, context);
    expect(bold.breakdown.colors.relation).toBe("triada");
    expect(describeColors(bold.breakdown.colors)).toBe("Rojo y amarillo forman una tríada: se vale, pero es arriesgado.");
    expect(outfitTips(bold, triad, byId, context)).toContain(
      "Cambia Playera roja o Shorts amarillos por una prenda neutra (negro, blanco, gris, beige o mezclilla).",
    );
    expect(outfitGrade(bold)).toBeLessThan(outfitGrade(harmonious));
  });

  it("niveles vecinos: lo dice y no rompe la regla", () => {
    const loafers = makeGarment({ type: "mocasines", name: "Mocasines cafés", formality: "semi_casual", colorFamilies: ["marron"] });
    const byId = byIdOf(tee, jeans, loafers);
    const items = { top: tee.id, bottom: jeans.id, footwear: loafers.id, accessories: [] };
    const check = analyzeOutfit(items, byId, context);
    expect(check.ok).toBe(true);
    expect(outfitTips(check, items, byId, context)).toContain(
      "Mocasines cafés es semi casual y lo demás casual: se vale, pero del mismo nivel se vería más parejo.",
    );
  });

  it("ocasión: dice qué prenda no va y una prenda vieja en algo arreglado resta mucho", () => {
    const shorts = makeGarment({ type: "shorts", name: "Shorts beige", colorFamilies: ["beige"] });
    const byId = byIdOf(tee, shorts, sneakers, jeans);
    const work = { ...context, occasion: "trabajo" as const };
    const items = { top: tee.id, bottom: shorts.id, footwear: sneakers.id, accessories: [] };
    const check = analyzeOutfit(items, byId, work);
    expect(check.ok).toBe(false);
    expect(check.broken).toContain(HARD_RULES.occasion);
    expect(outfitTips(check, items, byId, work)[0]).toBe("Para trabajo, cambia Shorts beige: no va con la ocasión.");

    const oldTee = makeGarment({ type: "playera", name: "Playera vieja", colorFamilies: ["blanco"], condition: "vieja" });
    const withOld = byIdOf(oldTee, jeans, sneakers);
    const oldItems = { top: oldTee.id, bottom: jeans.id, footwear: sneakers.id, accessories: [] };
    const date = { ...context, occasion: "cita" as const };
    const forDate = analyzeOutfit(oldItems, withOld, date);
    const everyday = analyzeOutfit(oldItems, withOld, { ...context, occasion: "diario" });
    expect(forDate.breakdown.parts.condition).toBe(0.5);
    expect(everyday.breakdown.parts.condition).toBe(0.5);
    // En una cita, además, cada prenda vieja resta 2 puntos aparte; en el día a día, no.
    expect(forDate.styleScore).toBeCloseTo(everyday.styleScore - SCORE_ADJUSTMENTS.wornOut);
    expect(outfitTips(forDate, oldItems, withOld, date)).toContain("Playera vieja se ve gastada: para cita usa una en mejor estado (cada una resta 2 puntos).");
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

  it("calificación del estilista de una prenda: solo si corresponde a como está ahora y a las reglas de ahora", () => {
    const review = {
      grade: 8.2,
      verdict: "Muy versátil",
      fingerprint: garmentFingerprint(toAiCatalogItem(tee)),
      rulesVersion: RULES_VERSION,
    } as GarmentReview;
    expect(currentGarmentReview({ ...tee, analysis: review })?.grade).toBe(8.2);
    expect(currentGarmentReview({ ...tee, analysis: review, name: "Playera blanca nueva" })).toBeNull();
    expect(currentGarmentReview({ ...tee, analysis: null })).toBeNull();
    // Uno hecho con las reglas de antes ya no se muestra como vigente (se puede volver a pedir).
    expect(currentGarmentReview({ ...tee, analysis: { ...review, rulesVersion: RULES_VERSION - 1 } })).toBeNull();
  });
});
