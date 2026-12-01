import { describe, expect, it } from "vitest";
import type { GarmentTags } from "@/lib/schemas/garment";
import { normalizeGarmentTags } from "@/lib/server/garment-analysis";

const BASE: GarmentTags = {
  isGarment: true,
  rejectionReason: "algo que debería borrarse",
  type: "sudadera",
  category: "bottom", // incoherente a propósito
  name: "  Sudadera   negra con estampado  ",
  colors: [
    { name: "Negro", hex: "#111111" },
    { name: "Rojo", hex: "#d62828" },
    { name: "Raro", hex: "rojo" },
  ],
  colorFamilies: ["negro", "rojo", "negro", "blanco", "gris"],
  pattern: "grafico",
  formality: "casual",
  seasons: ["invierno", "invierno"],
  occasions: ["diario"],
  styles: ["streetwear", "casual", "urbano", "deportivo"],
  material: "algodón",
  fit: "holgado",
  photoView: "espalda",
  printPlacement: "espalda",
  description: "Sudadera negra con un gráfico grande en la espalda.",
};

describe("normalizeGarmentTags", () => {
  const tags = normalizeGarmentTags(BASE);

  it("deriva la categoría del tipo", () => {
    expect(tags.category).toBe("top");
  });

  it("limpia espacios del nombre y quita el motivo de rechazo si sí es prenda", () => {
    expect(tags.name).toBe("Sudadera negra con estampado");
    expect(tags.rejectionReason).toBeNull();
  });

  it("descarta hex inválidos y los pasa a mayúsculas", () => {
    expect(tags.colors).toEqual([
      { name: "Negro", hex: "#111111" },
      { name: "Rojo", hex: "#D62828" },
    ]);
  });

  it("quita duplicados y limita familias de color y estilos a 3", () => {
    expect(tags.colorFamilies).toEqual(["negro", "rojo", "blanco"]);
    expect(tags.seasons).toEqual(["invierno"]);
    expect(tags.styles).toHaveLength(3);
  });

  it("conserva un motivo de rechazo cuando no es prenda", () => {
    const rejected = normalizeGarmentTags({ ...BASE, isGarment: false, rejectionReason: null });
    expect(rejected.rejectionReason).toBe("No parece una prenda.");
  });

  it("recorta descripciones demasiado largas", () => {
    const long = normalizeGarmentTags({ ...BASE, description: "a".repeat(400) });
    expect(long.description.length).toBeLessThanOrEqual(280);
    expect(long.description.endsWith("…")).toBe(true);
  });
});
