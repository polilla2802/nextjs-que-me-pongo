import { describe, expect, it } from "vitest";
import { analyzeOutfit } from "@/lib/cabina/analysis";
import { toAiCatalogItem } from "@/lib/cabina/catalog";
import { scoreGarment } from "@/lib/cabina/garment-rules";
import { SCORE_ADJUSTMENTS } from "@/lib/cabina/outfit-rules";
import { analyzeDeclutter, describeSignal } from "@/lib/closet/declutter";
import { addDays } from "@/lib/dates";
import { conditionScoreOf, formatCondition, isFlawed, isWornOut } from "@/lib/schemas/condition";
import { emptyFormValues, garmentFormSchema, parseGarment, type Garment } from "@/lib/schemas/garment";
import { garmentFingerprint } from "@/lib/schemas/garment-review";
import { formatCatalogLine } from "@/lib/server/prompts/outfits";
import { makeGarment } from "./fixtures";

const entryOf = (garment: Garment) => ({ item: toAiCatalogItem(garment), category: garment.category });
const noColors = { favoriteColors: [], avoidColors: [] };

describe("calificación del estado (1 a 10)", () => {
  it("si la tiene manda; si no, sale del estado general; sin nada es null", () => {
    expect(conditionScoreOf({ condition: "nueva", conditionScore: 3 })).toBe(3);
    expect(conditionScoreOf({ condition: "usada", conditionScore: null })).toBe(8);
    expect(conditionScoreOf({ condition: null, conditionScore: null })).toBeNull();
    expect(isWornOut({ condition: "vieja", conditionScore: null })).toBe(true);
    expect(isWornOut({ condition: "vieja", conditionScore: 7 })).toBe(false);
    expect(isWornOut({ condition: null, conditionScore: 4 })).toBe(true);
    expect(isFlawed({ condition: "nueva", conditionScore: 6 })).toBe(true);
    expect(isFlawed({ condition: "usada", conditionScore: null })).toBe(false);
    expect(formatCondition({ condition: "usada", conditionScore: 7 })).toBe("Usada · 7/10 (buen estado)");
    expect(formatCondition({ condition: null, conditionScore: 2 })).toBe("2/10 (muy gastada)");
    expect(formatCondition({ condition: "vieja", conditionScore: null })).toBe("Vieja");
  });

  it("el formulario la valida (entero del 1 al 10) y sin ella guarda null; Firestore ignora lo inválido", () => {
    const base = { ...emptyFormValues(), name: "Playera", type: "playera" as const, formality: "casual" as const, colorFamilies: ["negro" as const] };
    expect(garmentFormSchema.parse(base).conditionScore).toBeNull();
    expect(garmentFormSchema.parse({ ...base, conditionScore: 7 }).conditionScore).toBe(7);
    expect(garmentFormSchema.safeParse({ ...base, conditionScore: 0 }).success).toBe(false);
    expect(garmentFormSchema.safeParse({ ...base, conditionScore: 7.5 }).success).toBe(false);
    const stored = { type: "playera", photos: [{ id: "m", path: "p", url: "u", thumbPath: "t", thumbUrl: "t", width: 1, height: 1, view: "frente" }] };
    expect(parseGarment("a", { ...stored, conditionScore: 6 })?.conditionScore).toBe(6);
    expect(parseGarment("b", { ...stored, conditionScore: 11 })?.conditionScore).toBeNull();
    expect(parseGarment("c", stored)?.conditionScore).toBeNull();
  });

  it("La Cabina y el estilista la ven en la ficha de la prenda", () => {
    const shirt = makeGarment({ type: "camisa", condition: "usada", conditionScore: 6 });
    expect(formatCatalogLine({ alias: "p1", item: toAiCatalogItem(shirt), category: shirt.category })).toContain("estado usada · 6/10 (con detalles)");
  });

  it("calificación de la prenda: el estado pesa en \"te queda\" y la calificación manual lo afina", () => {
    const closet = [makeGarment({ type: "jeans" })];
    // Sin colores, corte ni estilos en el perfil, el estado se queda con los 5 puntos de "te queda".
    const points = (garment: Garment) => scoreGarment(entryOf(garment), [...closet, garment].map(entryOf), noColors).parts.condition;
    expect(points(makeGarment({ condition: "nueva" }))).toBeCloseTo(5);
    expect(points(makeGarment({ condition: "usada" }))).toBeCloseTo(4.25);
    expect(points(makeGarment({ condition: "vieja" }))).toBeCloseTo(1.25);
    expect(points(makeGarment({ condition: "nueva", conditionScore: 3 }))).toBeCloseTo(0.75);
    // Sin estado marcado cuenta como buen estado promedio.
    expect(points(makeGarment())).toBeCloseTo(3.5);
  });

  it("outfit: una prenda gastada o con detalles resta aparte en algo arreglado, no en el día a día", () => {
    const jeans = makeGarment({ type: "jeans", pattern: "mezclilla", colorFamilies: ["azul"], condition: "nueva" });
    const shoes = makeGarment({ type: "tenis", colorFamilies: ["blanco"], condition: "nueva" });
    const outfit = (top: Garment, occasion: "cita" | "diario") =>
      analyzeOutfit({ top: top.id, bottom: jeans.id, footwear: shoes.id, accessories: [] }, new Map([top, jeans, shoes].map((g) => [g.id, g])), {
        formality: "casual",
        season: null,
        occasion,
        today: "2026-12-21",
        profile: {},
      });
    const tee = (conditionScore: number) => makeGarment({ type: "playera", colorFamilies: ["blanco"], condition: "nueva", conditionScore });
    const worn = tee(3);
    const flawed = tee(6);
    const good = tee(9);
    expect(outfit(worn, "cita").breakdown.wornOutIds).toEqual([worn.id]);
    expect(outfit(flawed, "cita").breakdown.flawedIds).toEqual([flawed.id]);
    // En la cita, la de detalles resta aparte; en el día a día, solo cuenta su estado.
    const gap = (garment: Garment, occasion: "cita" | "diario") => outfit(good, occasion).styleScore - outfit(garment, occasion).styleScore;
    expect(gap(flawed, "cita") - gap(flawed, "diario")).toBeCloseTo(SCORE_ADJUSTMENTS.flawed);
    expect(gap(worn, "cita") - gap(worn, "diario")).toBeCloseTo(SCORE_ADJUSTMENTS.wornOut);
  });

  it("depuración: 4 o menos es gastada; 5 o 6 suma, pero sola no basta", () => {
    const today = "2026-12-21";
    const longAgo = new Date(2026, 0, 10);
    const base = [
      makeGarment({ type: "playera", colorFamilies: ["blanco"], createdAt: longAgo, wornDates: [addDays(today, -2)] }),
      makeGarment({ type: "jeans", colorFamilies: ["azul"], pattern: "mezclilla", createdAt: longAgo, wornDates: [addDays(today, -2)] }),
    ];
    const context = { today, avoidColors: [], favoriteColors: [], outfits: [] };
    const worn = makeGarment({ type: "camisa", colorFamilies: ["negro"], condition: "nueva", conditionScore: 3, createdAt: longAgo, wornDates: [addDays(today, -5)] });
    const flawedUsed = makeGarment({ type: "camisa", colorFamilies: ["gris"], conditionScore: 6, createdAt: longAgo, wornDates: [addDays(today, -40)] });
    const flawedIdle = makeGarment({ type: "camisa", colorFamilies: ["caqui"], conditionScore: 5, createdAt: longAgo, wornDates: [addDays(today, -100)] });
    const analysis = analyzeDeclutter([...base, worn, flawedUsed, flawedIdle], context);
    const byId = new Map(analysis.candidates.map((candidate) => [candidate.garmentId, candidate]));
    expect(byId.get(worn.id)?.signals[0]).toEqual({ kind: "vieja", score: 3 });
    expect(describeSignal(byId.get(worn.id)!.signals[0], { today, nameOf: () => "" })).toBe("Está gastada (le pusiste 3/10)");
    expect(byId.has(flawedUsed.id)).toBe(false);
    expect(byId.get(flawedIdle.id)?.signals).toContainEqual({ kind: "con_detalles", score: 5 });
  });

  it("la huella del análisis cambia al ponerle calificación, pero no cambia la de las prendas que no la tienen", () => {
    const garment = makeGarment({ type: "playera", condition: "usada" });
    const fingerprint = garmentFingerprint(toAiCatalogItem(garment));
    expect(garmentFingerprint(toAiCatalogItem({ ...garment, conditionScore: 7 }))).not.toBe(fingerprint);
    // Sin calificación, la huella es la de antes (los análisis guardados siguen vigentes).
    const legacy: Partial<ReturnType<typeof toAiCatalogItem>> = toAiCatalogItem(garment);
    delete legacy.conditionScore;
    expect(fingerprint).toBe(garmentFingerprint(legacy as ReturnType<typeof toAiCatalogItem>));
  });
});
