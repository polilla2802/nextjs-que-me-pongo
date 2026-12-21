import { describe, expect, it } from "vitest";
import { reviewGradeRange } from "@/lib/cabina/analysis";
import { toAiCatalogItem, toCatalogKeeping } from "@/lib/cabina/catalog";
import { pairWorks, scoreGarment } from "@/lib/cabina/garment-rules";
import type { AiCatalogItem } from "@/lib/schemas/api";
import { GARMENT_TYPES } from "@/lib/schemas/enums";
import { garmentFormSchema, parseGarment, emptyFormValues } from "@/lib/schemas/garment";
import { garmentFingerprint, garmentReviewMatches, type AiGarmentReview } from "@/lib/schemas/garment-review";
import { buildCombo, normalizeGarmentReview, reviewGarment } from "@/lib/server/garment-review";
import { buildCatalogEntries } from "@/lib/server/outfits";
import { formatGarmentReviewRequest } from "@/lib/server/prompts/garment-review";
import { formatCatalogLine } from "@/lib/server/prompts/outfits";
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

// Orden por id → alias: a-tee p1, b-jeans p2, c-shorts p3, d-tenis p4, e-camisa p5, f-pants p6, g-mocasines p7
const catalog: AiCatalogItem[] = [
  item("a-tee", "playera", "Playera blanca", { colorFamilies: ["blanco"], condition: "usada" }),
  item("b-jeans", "jeans", "Jeans oscuros", { pattern: "mezclilla", colorFamilies: ["azul"] }),
  item("c-shorts", "shorts", "Shorts florales", { pattern: "floral", colorFamilies: ["verde"] }),
  item("d-tenis", "tenis", "Tenis blancos", { colorFamilies: ["blanco"] }),
  item("e-camisa", "camisa", "Camisa de vestir", { formality: "formal", colorFamilies: ["azul"] }),
  item("f-pants", "pants", "Pants grises", { colorFamilies: ["gris"] }),
  item("g-mocasines", "mocasines", "Mocasines cafés", { formality: "formal", colorFamilies: ["marron"] }),
];
const entries = buildCatalogEntries(catalog);
const byId = new Map(entries.map((entry) => [entry.item.id, entry]));
const byAlias = new Map(entries.map((entry) => [entry.alias, entry]));
const profile = { styles: [], favoriteColors: ["blanco" as const], avoidColors: [] };
const tee = byId.get("a-tee")!;

describe("reglas de moda para una prenda", () => {
  it("dos prendas combinan si son de formalidad vecina, no compiten en estampado y sus colores no chocan", () => {
    expect(pairWorks(tee, byId.get("b-jeans")!)).toBe(true);
    expect(pairWorks(byId.get("e-camisa")!, byId.get("f-pants")!)).toBe(false); // formal con casual
    const plaid = { item: item("x", "camisa", "Cuadros", { pattern: "cuadros" }), category: "top" as const };
    expect(pairWorks(plaid, byId.get("c-shorts")!)).toBe(false); // dos estampados
    const green = { item: item("y", "playera", "Verde", { colorFamilies: ["verde"] }), category: "top" as const };
    const blue = { item: item("z", "shorts", "Azul", { colorFamilies: ["azul"] }), category: "bottom" as const };
    expect(pairWorks(green, blue)).toBe(false); // verde y azul chocan
    const winter = { item: item("w", "sueter", "Suéter", { seasons: ["invierno"] }), category: "top" as const };
    const summer = { item: item("v", "shorts", "Shorts", { seasons: ["verano"] }), category: "bottom" as const };
    expect(pairWorks(winter, summer)).toBe(false); // sin temporada en común
  });

  it("califica qué tanto combina con el clóset, su color, estampado, temporada y estado", () => {
    const check = scoreGarment(tee, entries, profile);
    // La playera casual combina con los jeans, los shorts y los pants (de abajo) y con los tenis.
    expect(check.partners.find((group) => group.category === "bottom")?.ids.sort()).toEqual(["b-jeans", "c-shorts", "f-pants"]);
    expect(check.partners.find((group) => group.category === "footwear")?.ids).toEqual(["d-tenis"]);
    expect(check.baseMatches).toBe(3);
    expect(check.parts).toEqual({ combos: 3, color: 2.5, pattern: 1, season: 1, condition: 1.2 });
    expect(check.score).toBeCloseTo(0.87);
    expect(check.favorite).toBe(true);
  });

  it("una prenda vieja o con un color que evitas califica más bajo", () => {
    const old = { ...tee, item: { ...tee.item, condition: "vieja" as const } };
    expect(scoreGarment(old, entries, profile).score).toBeLessThan(scoreGarment(tee, entries, profile).score);
    expect(scoreGarment(tee, entries, { favoriteColors: [], avoidColors: ["blanco"] }).parts.color).toBe(1);
  });
});

describe("outfits que propone el estilista con la prenda", () => {
  const ctx = { byAlias, byId, profile, today: "2026-12-02" };

  it("arma el outfit con la prenda y las que propone, cada una en su lugar", () => {
    const combo = buildCombo(tee, ["p2", "p4"], ctx);
    expect(combo?.items).toEqual({ top: "a-tee", bottom: "b-jeans", footwear: "d-tenis", accessories: [] });
    expect(combo?.rulesGrade).toBeGreaterThan(9);
  });

  it("no deja que otra prenda desplace a la analizada y descarta outfits incompletos o que rompen reglas", () => {
    expect(buildCombo(tee, ["p5", "p2"], ctx)?.items.top).toBe("a-tee"); // la camisa no reemplaza a la playera
    expect(buildCombo(tee, ["p4"], ctx)).toBeNull(); // sin nada abajo
    expect(buildCombo(tee, ["p99"], ctx)).toBeNull(); // id inventado
    expect(buildCombo(byId.get("e-camisa")!, ["p6", "p7"], ctx)).toBeNull(); // camisa formal con pants: formalidades opuestas
  });

  it("deja lista la respuesta: rango, ids por nombres y solo outfits válidos y distintos", () => {
    const raw: AiGarmentReview = {
      grade: 2,
      verdict: "Básico que rinde",
      description: "La p1 combina con todo.",
      whyItWorks: ["El blanco ilumina tu cara", "El blanco ilumina tu cara"],
      features: ["Neutra", "Versátil"],
      occasions: ["diario", "viaje"],
      useCases: ["Salir por un café"],
      combos: [
        { title: "Casual de siempre", pieces: ["p2", "p4"], reason: "Con los jeans p2 nunca falla." },
        { title: "Repetido", pieces: ["p4", "p2"], reason: "Igual al primero." },
        { title: "Imposible", pieces: ["p4"], reason: "Le falta lo de abajo." },
      ],
      tips: ["Fájala con los Jeans oscuros"],
    };
    const check = scoreGarment(tee, entries, profile);
    const review = normalizeGarmentReview(raw, {
      target: tee,
      check,
      byAlias,
      byId,
      request: { profile, today: "2026-12-02" },
      usage: { model: "claude-sonnet-5-5", estimatedUSD: 0.015 },
    });
    expect(review.rulesGrade).toBe(8.7);
    expect(review.grade).toBe(reviewGradeRange(8.7, true).min);
    expect(review.description).toBe("La Playera blanca combina con todo.");
    expect(review.whyItWorks).toEqual(["El blanco ilumina tu cara"]);
    expect(review.combos).toHaveLength(1);
    expect(review.combos[0]).toMatchObject({ title: "Casual de siempre", reason: "Con los jeans Jeans oscuros nunca falla." });
    expect(review.fingerprint).toBe(garmentFingerprint(tee.item));
  });

  it("el prompt lleva la prenda, su estado, con qué combina según las reglas y el rango", () => {
    const check = scoreGarment(tee, entries, profile);
    const text = formatGarmentReviewRequest(tee, check, byId, { grade: 8.7, range: reviewGradeRange(8.7, true) }, "2026-12-02");
    expect(text).toContain("p1 | top · playera | Playera blanca");
    expect(text).toContain("- Estado: usada");
    expect(text).toContain("Pantalones y shorts (completan el outfit): p2, p3, p6");
    expect(text).toContain("Rango permitido para tu calificación: de 6.7 a 9.7");
  });

  it("rechaza una prenda que no está en el catálogo (antes de llamar a Claude)", async () => {
    await expect(reviewGarment({ garmentId: "no-existe", today: "2026-12-02", profile, catalog })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("estado de la prenda y análisis guardado", () => {
  it("el estado es opcional, lo marca la persona y se guarda como null si no lo marca", () => {
    const base = { ...emptyFormValues(), name: "Playera", type: "playera" as const, formality: "casual" as const, colorFamilies: ["negro" as const] };
    expect(garmentFormSchema.parse(base).condition).toBeNull();
    expect(garmentFormSchema.parse({ ...base, condition: "vieja" }).condition).toBe("vieja");
    expect(garmentFormSchema.safeParse({ ...base, condition: "rota" }).success).toBe(false);
  });

  it("La Cabina ve el estado en la ficha de cada prenda", () => {
    expect(formatCatalogLine(tee)).toContain("estado usada");
  });

  it("la huella cambia si cambia la ficha o el estado, pero no por usarla", () => {
    const garment = makeGarment({ type: "playera", condition: "nueva" });
    const fingerprint = garmentFingerprint(toAiCatalogItem(garment));
    expect(garmentFingerprint(toAiCatalogItem({ ...garment, wornDates: ["2026-12-02"], favorite: true }))).toBe(fingerprint);
    expect(garmentFingerprint(toAiCatalogItem({ ...garment, condition: "usada" }))).not.toBe(fingerprint);
    expect(garmentFingerprint(toAiCatalogItem({ ...garment, colorFamilies: ["rojo"] }))).not.toBe(fingerprint);
  });

  it("lee el estado y el análisis guardados aunque falten campos", () => {
    const photo = { id: "main", path: "p", url: "u", thumbPath: "tp", thumbUrl: "tu", width: 10, height: 10, view: "frente" };
    const garment = makeGarment({ type: "playera" });
    const stored = parseGarment("g1", {
      name: "Playera",
      type: "playera",
      photos: [photo],
      condition: "inventado",
      analysis: {
        grade: 8,
        verdict: "Bien",
        combos: [{ title: "Uno", reason: "x", items: { top: "a", bottom: "b", accessories: [] }, rulesGrade: 9 }, { title: "Roto" }],
        fingerprint: garmentFingerprint(toAiCatalogItem(garment)),
        occasions: ["cita", "nada"],
      },
    });
    expect(stored?.condition).toBeNull();
    // Un outfit guardado sin prendas no sirve: se descarta.
    expect(stored?.analysis?.combos.map((combo) => combo.title)).toEqual(["Uno"]);
    expect(stored?.analysis?.occasions).toEqual(["cita"]);
    expect(parseGarment("g1", { name: "Playera", type: "playera", photos: [photo], analysis: { grade: 8 } })?.analysis).toBeNull();
    expect(garmentReviewMatches(stored!.analysis!, toAiCatalogItem(garment))).toBe(true);
  });

  it("el clóset que se manda incluye la prenda aunque esté archivada", () => {
    const archived = makeGarment({ type: "playera", archived: true });
    const other = makeGarment({ type: "camisa", archived: true });
    const ids = toCatalogKeeping([archived, other], [archived.id]).map((entry) => entry.id);
    expect(ids).toEqual([archived.id]);
    expect(GARMENT_TYPES[toAiCatalogItem(archived).type]).toBe("top");
  });
});
