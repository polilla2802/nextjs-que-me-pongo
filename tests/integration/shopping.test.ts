/**
 * Prueba real de la lista de SHEIN contra Claude Sonnet con un clóset ficticio (≈ US$0.03–0.06 por llamada, hace 1).
 * No corre en `npm test`:
 *
 *   TEST_SHOPPING=1 npm run test:ai
 *   (opcional) TEST_AI_REPORT=/ruta/reporte.json para guardar el resultado
 */
import { writeFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import type { AiCatalogItem } from "@/lib/schemas/api";
import { GARMENT_TYPES } from "@/lib/schemas/enums";
import { MAX_SHOPPING_SUGGESTIONS, shoppingRequestSchema, type ShoppingRequest } from "@/lib/schemas/shopping";
import { suggestShopping } from "@/lib/server/shopping";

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

// Un clóset casual: le falta casi todo para la oficina (camisas, pantalón de vestir, zapatos).
const catalog: AiCatalogItem[] = [
  garment("t1", "playera", "Playera blanca básica", { colors: ["blanco"], colorFamilies: ["blanco"], occasions: ["diario"] }),
  garment("t2", "playera", "Playera negra oversized", { colors: ["negro"], occasions: ["diario"], condition: "vieja" }),
  garment("t3", "sudadera", "Sudadera gris con capucha", { colors: ["gris"], colorFamilies: ["gris"] }),
  garment("b1", "jeans", "Jeans azul oscuro rectos", { formality: "semi_casual", colors: ["azul índigo"], colorFamilies: ["azul_marino"], timesWorn: 12 }),
  garment("b2", "pants", "Jogger negro", { colors: ["negro"], occasions: ["deporte", "diario"] }),
  garment("f1", "tenis", "Tenis blancos de lona", { colors: ["blanco"], colorFamilies: ["blanco"] }),
  garment("h1", "gorra", "Gorra negra lisa"),
];

const request: ShoppingRequest = {
  goal: "Ropa para ir a la oficina, pulcra y cómoda",
  budgetMXN: 2500,
  today: "2026-12-03",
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
  sizes: { top: "L", bottom: "M", waistIn: 32, shoeMx: 27 },
  maxPricePerItemMXN: 700,
  catalog,
};

const ids = new Set(catalog.map((item) => item.id));

describe.skipIf(!process.env.TEST_SHOPPING || !process.env.ANTHROPIC_API_KEY)("Lista de SHEIN con Claude (real)", () => {
  it(
    "sugiere prendas concretas con talla, precio y búsqueda, ligadas a prendas del clóset",
    async () => {
      expect(shoppingRequestSchema.safeParse(request).success).toBe(true);
      const logs: string[] = [];
      const spy = vi.spyOn(console, "info").mockImplementation((message: string) => void logs.push(message));
      const started = performance.now();
      const result = await suggestShopping(request);
      const seconds = (performance.now() - started) / 1000;
      spy.mockRestore();

      if (process.env.TEST_AI_REPORT) {
        await writeFile(process.env.TEST_AI_REPORT, JSON.stringify({ result, logs, seconds }, null, 2));
      }

      expect(result.summary.length).toBeGreaterThan(20);
      expect(result.suggestions.length).toBeGreaterThanOrEqual(3);
      expect(result.suggestions.length).toBeLessThanOrEqual(MAX_SHOPPING_SUGGESTIONS);
      for (const suggestion of result.suggestions) {
        expect(suggestion.category).toBe(GARMENT_TYPES[suggestion.type]);
        expect(suggestion.searchQuery.length).toBeGreaterThan(3);
        expect(suggestion.searchQuery).not.toMatch(/\bp\d+\b/);
        expect(suggestion.why).not.toMatch(/\bp\d+\b/);
        expect(suggestion.pairsWith.every((id) => ids.has(id))).toBe(true);
        if (suggestion.priceMaxMXN != null) expect(suggestion.priceMaxMXN).toBeLessThanOrEqual(1000);
      }
      // Con un clóset así, debería relacionar al menos una sugerencia con lo que ya tiene.
      expect(result.suggestions.some((suggestion) => suggestion.pairsWith.length > 0)).toBe(true);
    },
    180_000,
  );
});
