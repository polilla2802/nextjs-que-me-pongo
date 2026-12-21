/**
 * Prueba real de la depuración contra Claude Sonnet con un clóset ficticio (≈ US$0.03–0.06 por llamada, hace 1).
 * No corre en `npm test`:
 *
 *   TEST_DECLUTTER=1 npm run test:ai
 *   (opcional) TEST_AI_REPORT=/ruta/reporte.json para guardar el resultado
 */
import { writeFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import type { AiCatalogItem } from "@/lib/schemas/api";
import { declutterRequestSchema, type DeclutterRequest } from "@/lib/schemas/declutter";
import { reviewDeclutter } from "@/lib/server/declutter";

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
    condition: "usada",
    conditionScore: null,
    favorite: false,
    timesWorn: 5,
    lastWorn: "2026-12-15",
    ...extra,
  };
}

// Un clóset con una camisa blanca vieja que se usa mucho (reemplazar), una playera naranja que evita y nunca usa,
// una tercera playera blanca repetida y una camisa de vestir que no combina con nada (pero es la única formal).
const catalog: AiCatalogItem[] = [
  garment("c1", "camisa", "Camisa blanca oxford", { formality: "semi_casual", colorFamilies: ["blanco"], condition: "vieja", timesWorn: 40, description: "Cuello y puños deslavados" }),
  garment("c2", "playera", "Playera naranja neón", { colorFamilies: ["naranja"], timesWorn: 0, lastWorn: null }),
  garment("c3", "playera", "Playera blanca 1", { colorFamilies: ["blanco"], condition: "nueva", timesWorn: 20 }),
  garment("c4", "playera", "Playera blanca 2", { colorFamilies: ["blanco"], timesWorn: 12 }),
  garment("c5", "playera", "Playera blanca 3", { colorFamilies: ["blanco"], condition: "vieja", timesWorn: 2, lastWorn: "2026-05-01" }),
  garment("c6", "camisa", "Camisa de vestir negra satinada", { formality: "formal", timesWorn: 1, lastWorn: "2026-02-14", occasions: ["fiesta"] }),
  garment("c7", "jeans", "Jeans azul oscuro", { pattern: "mezclilla", colorFamilies: ["azul_marino"], timesWorn: 30 }),
  garment("c8", "pants", "Jogger gris", { colorFamilies: ["gris"], timesWorn: 15 }),
  garment("c9", "tenis", "Tenis blancos", { colorFamilies: ["blanco"], timesWorn: 35 }),
];

const request: DeclutterRequest = {
  today: "2026-12-21",
  profile: {
    clothingLine: "hombre",
    age: 30,
    build: "atletica",
    skinTone: "morena",
    undertone: "calido",
    fitPreference: "regular",
    styles: ["casual", "smart_casual"],
    favoriteColors: ["azul_marino", "negro"],
    avoidColors: ["naranja"],
  },
  catalog,
  candidates: [
    { id: "c1", signals: ["Está vieja o gastada", "La usaste hace 6 días", "Sale en 3 de tus outfits guardados"] },
    { id: "c2", signals: ["Nunca la has usado (la subiste hace 8 meses)", "Es de un color que evitas (naranja)"] },
    { id: "c5", signals: ["Está vieja o gastada", "No la usas desde hace 7 meses", "Tienes 3 casi iguales; te conviene más Playera blanca 1"] },
    { id: "c6", signals: ["No combina con nada de tu clóset", "No la usas desde hace 10 meses"] },
  ],
};

describe.skipIf(!process.env.TEST_DECLUTTER || !process.env.ANTHROPIC_API_KEY)("Depuración con Claude (real)", () => {
  it(
    "decide qué depurar, a dónde va y con qué reemplazarlo, sin ids en los textos",
    async () => {
      expect(declutterRequestSchema.safeParse(request).success).toBe(true);
      const logs: string[] = [];
      const spy = vi.spyOn(console, "info").mockImplementation((message: string) => void logs.push(message));
      const started = performance.now();
      const result = await reviewDeclutter(request);
      const seconds = (performance.now() - started) / 1000;
      spy.mockRestore();

      if (process.env.TEST_AI_REPORT) {
        await writeFile(process.env.TEST_AI_REPORT, JSON.stringify({ result, logs, seconds }, null, 2));
      }

      expect(result.summary.length).toBeGreaterThan(20);
      expect(result.items.length).toBeGreaterThanOrEqual(3);
      const candidateIds = new Set(request.candidates.map((candidate) => candidate.id));
      for (const item of result.items) {
        expect(candidateIds.has(item.garmentId)).toBe(true);
        expect(item.reason).not.toMatch(/\bp\d+\b/);
        expect(item.destination == null).toBe(item.verdict === "conservar");
        if (item.replacement) {
          expect(item.replacement.colorFamily).not.toBe("naranja");
          expect(item.replacement.searchQuery).not.toMatch(/\bp\d+\b/);
        }
      }
      // La playera naranja que evita y nunca usa se va; la camisa blanca vieja tan usada se reemplaza.
      const byId = new Map(result.items.map((item) => [item.garmentId, item]));
      expect(byId.get("c2")?.verdict).toBe("depurar");
      expect(byId.get("c1")?.replacement).not.toBeNull();
    },
    180_000,
  );
});
