import { describe, expect, it } from "vitest";
import { garmentAnalysisRequestSchema, MAX_ANALYSIS_IMAGES, MAX_ANALYSIS_TOTAL_BASE64 } from "@/lib/schemas/api";
import type { GarmentTags } from "@/lib/schemas/garment";
import { analysisInstruction, normalizeGarmentTags, photoLabel } from "@/lib/server/garment-analysis";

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
  photoViews: ["espalda"],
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

  it("deja una vista por foto: supone las que falten y recorta las que sobren", () => {
    expect(tags.photoViews).toEqual(["espalda"]);
    expect(tags.photoView).toBe("espalda");
    const three = normalizeGarmentTags({ ...BASE, photoViews: ["frente"] }, 3);
    expect(three.photoViews).toEqual(["frente", "espalda", "detalle"]);
    expect(three.photoView).toBe("frente");
    expect(normalizeGarmentTags({ ...BASE, photoViews: ["frente", "espalda", "detalle"] }, 2).photoViews).toEqual(["frente", "espalda"]);
    expect(normalizeGarmentTags({ ...BASE, photoViews: [] }, 1).photoViews).toEqual(["frente"]);
  });

  it("quita las ocasiones a las que su tipo nunca va", () => {
    const joggers = normalizeGarmentTags({ ...BASE, type: "pants", occasions: ["trabajo", "diario", "deporte", "cita", "diario"] });
    expect(joggers.occasions).toEqual(["diario", "deporte"]);
    const shirt = normalizeGarmentTags({ ...BASE, type: "camisa", occasions: ["trabajo", "deporte", "cena"] });
    expect(shirt.occasions).toEqual(["trabajo", "cena"]);
    const guayabera = normalizeGarmentTags({ ...BASE, type: "guayabera", occasions: ["cena", "deporte", "fiesta"] });
    expect(guayabera.occasions).toEqual(["cena", "fiesta"]);
  });

  it("recorta descripciones demasiado largas", () => {
    const long = normalizeGarmentTags({ ...BASE, description: "a".repeat(400) });
    expect(long.description.length).toBeLessThanOrEqual(280);
    expect(long.description.endsWith("…")).toBe(true);
  });
});

describe("análisis con varias fotos", () => {
  const image = (length = 200) => ({ base64: "A".repeat(length), mediaType: "image/jpeg" as const });

  it("acepta la galería (la principal primero) y también el formato de una sola foto", () => {
    expect(garmentAnalysisRequestSchema.parse({ images: [image(), image()] }).images).toHaveLength(2);
    expect(garmentAnalysisRequestSchema.parse({ imageBase64: "A".repeat(200), mediaType: "image/jpeg" })).toEqual({ images: [image()] });
  });

  it("rechaza sin fotos, de más o si juntas pesan demasiado", () => {
    expect(garmentAnalysisRequestSchema.safeParse({ images: [] }).success).toBe(false);
    expect(garmentAnalysisRequestSchema.safeParse({ images: Array.from({ length: MAX_ANALYSIS_IMAGES + 1 }, () => image()) }).success).toBe(false);
    const half = Math.ceil(MAX_ANALYSIS_TOTAL_BASE64 / 2) + 10;
    const heavy = garmentAnalysisRequestSchema.safeParse({ images: [image(half), image(half)] });
    expect(heavy.success).toBe(false);
    expect(heavy.error?.issues[0]?.message).toBe("Las fotos pesan demasiado juntas");
    expect(garmentAnalysisRequestSchema.safeParse({ images: [{ base64: "data:image/jpeg;base64,AAAA".padEnd(200, "A"), mediaType: "image/jpeg" }] }).success).toBe(false);
  });

  it("a la IA le dice cuál foto es cuál y que son de la misma prenda", () => {
    expect(photoLabel(0, 1)).toBe("Foto de la prenda:");
    expect(photoLabel(0, 3)).toBe("Foto 1 de 3 (la principal):");
    expect(photoLabel(2, 3)).toBe("Foto 3 de 3:");
    expect(analysisInstruction(1)).toBe("Cataloga esta prenda.");
    expect(analysisInstruction(2)).toContain("Son 2 fotos de la MISMA prenda");
    expect(analysisInstruction(2)).toContain("photoViews");
  });
});
