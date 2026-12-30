import { describe, expect, it } from "vitest";
import { costPerUse, describeTimesWorn, isNewGarment, isUnused, mostWornId } from "@/lib/closet/stats";
import { addDays, daysBetween, describeDaysAgo, formatShortDate, localDateKey } from "@/lib/dates";
import { formatMXN } from "@/lib/format";
import { GARMENT_TYPE_KEYS, GARMENT_TYPE_NAMES } from "@/lib/schemas/enums";
import {
  defaultSizeFor,
  emptyFormValues,
  formValuesFromTags,
  garmentFormSchema,
  guessNextView,
  normalizeSize,
  parseGarment,
  type GarmentTags,
} from "@/lib/schemas/garment";
import { makeGarment } from "./fixtures";

const TAGS: GarmentTags = {
  isGarment: true,
  rejectionReason: null,
  type: "sudadera",
  category: "top",
  name: "Sudadera negra con capucha",
  colors: [{ name: "Negro", hex: "#111111" }],
  colorFamilies: ["negro", "blanco", "gris", "rojo"],
  pattern: "grafico",
  formality: "casual",
  seasons: ["invierno"],
  occasions: ["diario"],
  styles: ["streetwear", "urbano", "casual", "deportivo"],
  material: "Algodón",
  fit: "holgado",
  photoViews: ["espalda"],
  printPlacement: "espalda",
  description: "Sudadera con estampado en la espalda.",
};

describe("formulario de prenda", () => {
  it("parte de las etiquetas de la IA y respeta los máximos", () => {
    const values = formValuesFromTags(TAGS, "M");
    expect(values.colorFamilies).toHaveLength(3);
    expect(values.styles).toHaveLength(3);
    expect(values.size).toBe("M");
    expect(garmentFormSchema.safeParse(values).success).toBe(true);
  });

  it("convierte textos vacíos en null y normaliza la talla", () => {
    const fields = garmentFormSchema.parse({ ...formValuesFromTags(TAGS), material: "  ", size: " xl ", brand: "", priceMXN: undefined });
    expect(fields).toMatchObject({ material: null, size: "XL", brand: null, priceMXN: null });
  });

  it("exige nombre, tipo, formalidad y al menos un color", () => {
    const result = garmentFormSchema.safeParse(emptyFormValues());
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((issue) => issue.path.join("."));
    expect(paths).toEqual(expect.arrayContaining(["name", "type", "formality", "colorFamilies"]));
  });

  it("normalizeSize", () => {
    expect(normalizeSize("unitalla")).toBe("Unitalla");
    expect(normalizeSize("27 mx")).toBe("27 MX");
    expect(normalizeSize("32,30")).toBe("32/30");
    expect(normalizeSize("   ")).toBeNull();
  });

  it("talla sugerida según el perfil", () => {
    const sizes = { top: "L" as const, waistIn: 32, shoeMx: 27 };
    expect(defaultSizeFor("top", sizes)).toBe("L");
    expect(defaultSizeFor("bottom", sizes)).toBe("32");
    expect(defaultSizeFor("footwear", sizes)).toBe("27 MX");
    expect(defaultSizeFor("accessory", sizes)).toBe("");
    expect(defaultSizeFor("top", undefined)).toBe("");
  });

  it("cada tipo tiene nombre en singular", () => {
    for (const type of GARMENT_TYPE_KEYS) expect(GARMENT_TYPE_NAMES[type]).toBeTruthy();
  });
});

describe("prenda guardada", () => {
  const stored = {
    name: "Camisa",
    type: "camisa",
    category: "bottom", // incoherente a propósito: se recalcula
    formality: "formal",
    seasons: ["invierno", "otoño"],
    colorFamilies: ["blanco"],
    image: { path: "a", url: "b", thumbPath: "c", thumbUrl: "d", width: 1, height: 2 },
    wornDates: ["2026-11-05", "2026-11-01", "2026-11-05", 7],
    createdAt: { toDate: () => new Date(2026, 10, 1) },
  };

  it("tolera campos faltantes o inválidos", () => {
    const garment = parseGarment("x", stored);
    expect(garment).toMatchObject({
      id: "x",
      category: "top",
      seasons: ["invierno"],
      pattern: "otro",
      favorite: false,
      wornDates: ["2026-11-01", "2026-11-05"],
    });
    expect(garment?.createdAt).toBeInstanceOf(Date);
  });

  it("convierte la foto del formato anterior en una galería de una foto", () => {
    const garment = parseGarment("x", { ...stored, photoView: "espalda" });
    expect(garment?.photos).toEqual([{ id: "main", path: "a", url: "b", thumbPath: "c", thumbUrl: "d", width: 1, height: 2, view: "espalda" }]);
  });

  it("lee la galería y descarta fotos inválidas", () => {
    const photo = { id: "p1", path: "a", url: "b", thumbPath: "c", thumbUrl: "d", width: 3, height: 4, view: "detalle" };
    const garment = parseGarment("x", {
      ...stored,
      image: undefined,
      photos: [photo, { id: "roto" }, { ...photo, id: "p2", view: "inventada" }],
    });
    expect(garment?.photos.map((item) => [item.id, item.view])).toEqual([
      ["p1", "detalle"],
      ["p2", "frente"],
    ]);
  });

  it("descarta documentos sin tipo o sin foto", () => {
    expect(parseGarment("x", { ...stored, type: "nave" })).toBeNull();
    expect(parseGarment("x", { ...stored, image: undefined })).toBeNull();
    expect(parseGarment("x", { ...stored, image: undefined, photos: [] })).toBeNull();
  });

  it("sugiere la vista de las fotos nuevas", () => {
    expect(guessNextView([])).toBe("frente");
    expect(guessNextView(["frente"])).toBe("espalda");
    expect(guessNextView(["puesta"])).toBe("espalda");
    expect(guessNextView(["espalda"])).toBe("frente");
    expect(guessNextView(["frente", "espalda"])).toBe("detalle");
  });
});

describe("estadísticas de uso", () => {
  const today = "2026-12-01";

  it("costo por uso y veces usada", () => {
    const garment = makeGarment({ priceMXN: 450, wornDates: ["2026-10-01", "2026-11-01", "2026-11-15"] });
    expect(costPerUse(garment)).toBe(150);
    expect(costPerUse(makeGarment({ priceMXN: 450 }))).toBeNull();
    expect(describeTimesWorn(garment)).toBe("Usada 3 veces");
    expect(describeTimesWorn(makeGarment())).toBe("Sin usar");
  });

  it("nueva, sin usar y la más usada", () => {
    const recent = makeGarment({ createdAt: new Date(2026, 10, 28) });
    const old = makeGarment({ createdAt: new Date(2026, 6, 1) });
    const wornRecently = makeGarment({ createdAt: new Date(2026, 6, 1), wornDates: ["2026-11-20"] });
    expect(isNewGarment(recent, today)).toBe(true);
    expect(isNewGarment(old, today)).toBe(false);
    expect(isUnused(recent, today)).toBe(false);
    expect(isUnused(old, today)).toBe(true);
    expect(isUnused(wornRecently, today)).toBe(false);
    expect(mostWornId([recent, old, wornRecently])).toBe(wornRecently.id);
    expect(mostWornId([recent, old])).toBeNull();
  });
});

describe("fechas y formato", () => {
  it("claves de día", () => {
    expect(localDateKey(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(daysBetween("2026-11-01", "2026-12-01")).toBe(30);
  });

  it("textos relativos", () => {
    expect(describeDaysAgo("2026-12-01", "2026-12-01")).toBe("hoy");
    expect(describeDaysAgo("2026-11-30", "2026-12-01")).toBe("ayer");
    expect(describeDaysAgo("2026-11-17", "2026-12-01")).toBe("hace 2 semanas");
    expect(describeDaysAgo("2026-09-01", "2026-12-01")).toBe("hace 3 meses");
    expect(formatShortDate("2026-12-01")).toMatch(/^1 dic 2026$/);
  });

  it("pesos", () => {
    expect(formatMXN(450)).toBe("$450");
    expect(formatMXN(37.5)).toBe("$37.50");
  });
});
