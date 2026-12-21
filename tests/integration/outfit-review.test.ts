/**
 * Prueba real del estilista (análisis de un outfit) contra Claude con un clóset ficticio (≈ US$0.02 por llamada).
 * No corre en `npm test`:
 *
 *   TEST_OUTFIT_REVIEW=1 npm run test:ai -- outfit-review
 *   (opcional) TEST_AI_REPORT=/ruta/reporte.json para guardar el resultado
 */
import { writeFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import { reviewGradeRange } from "@/lib/cabina/analysis";
import type { AiCatalogItem, OutfitReviewRequest } from "@/lib/schemas/api";
import { OCCASIONS } from "@/lib/schemas/enums";
import { reviewOutfit } from "@/lib/server/outfit-review";

function garment(id: string, type: AiCatalogItem["type"], name: string, extra: Partial<AiCatalogItem> = {}): AiCatalogItem {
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
    fit: "regular",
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
  garment("t1", "playera", "Playera blanca básica", { colors: ["blanco"], colorFamilies: ["blanco"], occasions: ["diario"] }),
  garment("t2", "camisa", "Camisa Oxford azul cielo", { formality: "semi_formal", colors: ["azul cielo"], colorFamilies: ["azul"], material: "algodón oxford", occasions: ["trabajo", "cita"] }),
  garment("b1", "jeans", "Jeans azul oscuro rectos", { formality: "semi_casual", colors: ["azul índigo"], colorFamilies: ["azul_marino"], pattern: "mezclilla" }),
  garment("b2", "pantalon", "Chino caqui", { formality: "semi_formal", colors: ["caqui"], colorFamilies: ["caqui"], fit: "ajustado" }),
  garment("o2", "saco", "Blazer azul marino", { formality: "semi_formal", colors: ["azul marino"], colorFamilies: ["azul_marino"], material: "lana", favorite: true }),
  garment("f1", "tenis", "Tenis blancos de piel", { formality: "semi_casual", colors: ["blanco"], colorFamilies: ["blanco"] }),
  garment("f2", "mocasines", "Mocasines cafés", { formality: "semi_formal", colors: ["café"], colorFamilies: ["marron"], material: "piel" }),
  garment("a1", "reloj", "Reloj plateado", { formality: "semi_formal", colors: ["plateado"], colorFamilies: ["gris"] }),
];

const request: OutfitReviewRequest = {
  items: { top: "t2", bottom: "b2", outerwear: "o2", footwear: "f2", accessories: ["a1"] },
  formality: "semi_formal",
  season: "invierno",
  occasion: "trabajo",
  today: "2026-12-02",
  profile: {
    clothingLine: "hombre",
    age: 30,
    heightCm: 178,
    weightKg: 80,
    build: "atletica",
    bodyShape: "triangulo_invertido",
    skinTone: "morena",
    undertone: "calido",
    fitPreference: "regular",
    styles: ["casual", "smart_casual"],
    favoriteColors: ["azul_marino", "negro"],
    avoidColors: ["rosa"],
  },
  catalog,
};

describe.skipIf(!process.env.TEST_OUTFIT_REVIEW || !process.env.ANTHROPIC_API_KEY)("el estilista con Claude (real)", () => {
  it(
    "califica dentro del rango de las reglas y explica el outfit sin ids",
    async () => {
      const logs: string[] = [];
      const spy = vi.spyOn(console, "info").mockImplementation((message: string) => void logs.push(message));
      const started = performance.now();
      const { review } = await reviewOutfit(request);
      const seconds = (performance.now() - started) / 1000;
      spy.mockRestore();

      if (process.env.TEST_AI_REPORT) {
        await writeFile(process.env.TEST_AI_REPORT, JSON.stringify({ review, logs, seconds }, null, 2));
      }

      const range = reviewGradeRange(review.rulesGrade, review.rulesOk);
      expect(review.grade).toBeGreaterThanOrEqual(range.min);
      expect(review.grade).toBeLessThanOrEqual(range.max);
      expect(review.verdict.length).toBeGreaterThan(2);
      expect(review.description.length).toBeGreaterThan(30);
      expect(review.whyItWorks.length).toBeGreaterThanOrEqual(1);
      expect(review.features.length).toBeGreaterThanOrEqual(1);
      expect(review.useCases.length).toBeGreaterThanOrEqual(1);
      expect(review.improvements.length).toBeGreaterThanOrEqual(1);
      expect(review.occasions.every((occasion) => OCCASIONS.includes(occasion))).toBe(true);
      const allText = [review.verdict, review.description, ...review.whyItWorks, ...review.features, ...review.useCases, ...review.improvements].join(" ");
      expect(allText).not.toMatch(/\bp\d+\b/);
    },
    180_000,
  );
});
