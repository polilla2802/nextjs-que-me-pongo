import type { Garment } from "@/lib/schemas/garment";
import { GARMENT_TYPES, type GarmentType } from "@/lib/schemas/enums";

let counter = 0;

/** Prenda de prueba con valores razonables; se sobrescribe lo que importe en cada caso. */
export function makeGarment(overrides: Partial<Garment> & { type?: GarmentType } = {}): Garment {
  counter += 1;
  const type = overrides.type ?? "playera";
  return {
    id: `g${counter}`,
    name: `Prenda ${counter}`,
    type,
    category: GARMENT_TYPES[type],
    formality: "casual",
    seasons: [],
    colorFamilies: ["negro"],
    colors: [{ name: "Negro", hex: "#111111" }],
    pattern: "liso",
    fit: null,
    material: null,
    size: null,
    brand: null,
    priceMXN: null,
    occasions: [],
    styles: [],
    description: "",
    printPlacement: "ninguno",
    photos: [{ id: "main", path: "p", url: "u", thumbPath: "tp", thumbUrl: "tu", width: 900, height: 1200, view: "frente" }],
    ai: null,
    favorite: false,
    archived: false,
    wornDates: [],
    createdAt: new Date(2026, 10, 1, 12),
    updatedAt: null,
    condition: null,
    conditionScore: null,
    analysis: null,
    laundrySince: null,
    retired: null,
    ...overrides,
  };
}
