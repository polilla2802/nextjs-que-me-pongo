import { describe, expect, it } from "vitest";
import {
  COLOR_FAMILIES,
  COLOR_FAMILY_INFO,
  GARMENT_CATEGORIES,
  GARMENT_TYPE_KEYS,
  GARMENT_TYPE_LABELS,
  GARMENT_TYPES,
} from "@/lib/schemas/enums";

describe("taxonomía de prendas", () => {
  it("cada tipo de prenda pertenece a una categoría válida", () => {
    for (const type of GARMENT_TYPE_KEYS) {
      expect(GARMENT_CATEGORIES).toContain(GARMENT_TYPES[type]);
    }
  });

  it("cada tipo tiene etiqueta en español", () => {
    for (const type of GARMENT_TYPE_KEYS) {
      expect(GARMENT_TYPE_LABELS[type]).toBeTruthy();
    }
  });

  it("cada categoría tiene al menos un tipo", () => {
    const used = new Set(Object.values(GARMENT_TYPES));
    for (const category of GARMENT_CATEGORIES) {
      expect(used.has(category)).toBe(true);
    }
  });
});

describe("paleta de colores", () => {
  it("cada color tiene etiqueta y hex válido", () => {
    for (const color of COLOR_FAMILIES) {
      expect(COLOR_FAMILY_INFO[color].label).toBeTruthy();
      expect(COLOR_FAMILY_INFO[color].hex).toMatch(/^#[0-9A-F]{6}$/i);
    }
  });
});
