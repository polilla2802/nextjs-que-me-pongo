/**
 * Prueba real de La Cabina contra Claude Sonnet con un clóset ficticio (≈ US$0.03 por llamada, hace 2).
 * No corre en `npm test`:
 *
 *   TEST_OUTFITS=1 npm run test:ai
 *   (opcional) TEST_AI_REPORT=/ruta/reporte.json para guardar el resultado
 */
import { writeFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import type { AiCatalogItem, OutfitsRequest } from "@/lib/schemas/api";
import { outfitGarmentIds } from "@/lib/schemas/outfit";
import { suggestOutfits } from "@/lib/server/outfits";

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
  garment("t2", "camisa", "Camisa Oxford azul cielo", { formality: "semi_formal", colors: ["azul cielo"], colorFamilies: ["azul"], occasions: ["trabajo", "cita"] }),
  garment("t3", "polo", "Polo negro de piqué", { formality: "semi_casual", colors: ["negro"], occasions: ["cita", "cena"] }),
  garment("t4", "sueter", "Suéter gris de punto fino", { formality: "semi_casual", seasons: ["invierno"], colors: ["gris"], colorFamilies: ["gris"] }),
  garment("b1", "jeans", "Jeans azul oscuro rectos", { formality: "semi_casual", colors: ["azul índigo"], colorFamilies: ["azul_marino"], timesWorn: 12, lastWorn: "2026-11-29" }),
  garment("b2", "pantalon", "Chino caqui", { formality: "semi_formal", colors: ["caqui"], colorFamilies: ["caqui"] }),
  garment("b3", "pants", "Jogger negro", { colors: ["negro"], occasions: ["deporte", "diario"] }),
  garment("o1", "chamarra", "Chamarra de mezclilla", { seasons: ["invierno"], colors: ["azul deslavado"], colorFamilies: ["azul"] }),
  garment("o2", "saco", "Blazer azul marino", { formality: "semi_formal", colors: ["azul marino"], colorFamilies: ["azul_marino"], favorite: true }),
  garment("f1", "tenis", "Tenis blancos de piel", { formality: "semi_casual", colors: ["blanco"], colorFamilies: ["blanco"] }),
  garment("f2", "mocasines", "Mocasines cafés", { formality: "semi_formal", colors: ["café"], colorFamilies: ["marron"] }),
  garment("f3", "botas", "Botas negras chelsea", { formality: "semi_casual", seasons: ["invierno"] }),
  garment("h1", "gorra", "Gorra negra lisa"),
  garment("a1", "reloj", "Reloj plateado", { formality: "semi_formal", colors: ["plateado"], colorFamilies: ["gris"] }),
];

const baseRequest: OutfitsRequest = {
  formality: "semi_casual",
  season: "invierno",
  occasion: "cita",
  notes: "",
  today: "2026-12-01",
  lockedIds: [],
  avoidIds: [],
  previous: [],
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

const ids = new Set(catalog.map((item) => item.id));

describe.skipIf(!process.env.TEST_OUTFITS || !process.env.ANTHROPIC_API_KEY)("La Cabina con Claude (real)", () => {
  it(
    "arma outfits completos con prendas del clóset y respeta el candado",
    async () => {
      const logs: string[] = [];
      const spy = vi.spyOn(console, "info").mockImplementation((message: string) => void logs.push(message));
      const started = performance.now();
      const first = await suggestOutfits(baseRequest);
      const firstSeconds = (performance.now() - started) / 1000;

      const lockedId = "o2";
      const second = await suggestOutfits({
        ...baseRequest,
        lockedIds: [lockedId],
        previous: first.outfits.map((outfit) => outfitGarmentIds(outfit.items)),
      });
      const totalSeconds = (performance.now() - started) / 1000;
      spy.mockRestore();

      if (process.env.TEST_AI_REPORT) {
        await writeFile(
          process.env.TEST_AI_REPORT,
          JSON.stringify({ first, second, logs, seconds: { first: firstSeconds, total: totalSeconds } }, null, 2),
        );
      }

      for (const result of [first, second]) {
        expect(result.outfits.length).toBeGreaterThanOrEqual(1);
        expect(result.outfits.length).toBeLessThanOrEqual(3);
        for (const outfit of result.outfits) {
          const pieces = outfitGarmentIds(outfit.items);
          expect(pieces.every((id) => ids.has(id))).toBe(true);
          expect(Boolean((outfit.items.top && outfit.items.bottom) || outfit.items.onepiece)).toBe(true);
          expect(outfit.explanation.length).toBeGreaterThan(20);
          expect(outfit.explanation).not.toMatch(/\bp\d+\b/);
        }
      }
      for (const outfit of second.outfits) expect(outfit.items.outerwear).toBe(lockedId);
    },
    240_000,
  );
});
