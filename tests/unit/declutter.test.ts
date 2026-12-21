import { describe, expect, it } from "vitest";
import {
  analyzeDeclutter,
  candidatesForStylist,
  describeSignal,
  goalFromReplacements,
  KEEP_SNOOZE_DAYS,
  type DeclutterContext,
} from "@/lib/closet/declutter";
import { addDays } from "@/lib/dates";
import type { AiCatalogItem } from "@/lib/schemas/api";
import type { AiDeclutter } from "@/lib/schemas/declutter";
import { GARMENT_TYPES, type GarmentType } from "@/lib/schemas/enums";
import { parseGarment, type Garment } from "@/lib/schemas/garment";
import { sanitizeDeclutter } from "@/lib/server/declutter-validation";
import type { CatalogEntry } from "@/lib/server/prompts/outfits";
import { makeGarment } from "./fixtures";

const today = "2026-12-21";
const longAgo = new Date(2026, 0, 10);
const base: DeclutterContext = { today, avoidColors: [], favoriteColors: [], outfits: [] };

/** Un clóset con uso marcado: así se puede juzgar qué no se usa. */
function closet(...extra: Garment[]): Garment[] {
  const worn = (type: GarmentType, color: Garment["colorFamilies"][number], pattern: Garment["pattern"] = "liso") =>
    makeGarment({ type, colorFamilies: [color], pattern, createdAt: longAgo, wornDates: [addDays(today, -5)] });
  return [
    worn("playera", "blanco"),
    worn("playera", "gris"),
    worn("camisa", "azul_marino"),
    worn("jeans", "azul", "mezclilla"),
    worn("pantalon", "negro"),
    worn("pantalon", "caqui"),
    worn("tenis", "blanco"),
    ...extra,
  ];
}

const ids = (analysis: ReturnType<typeof analyzeDeclutter>) => analysis.candidates.map((candidate) => candidate.garmentId);

describe("depuración: reglas", () => {
  it("marca una prenda vieja y una que no usas hace meses; no toca lo que sí usas", () => {
    const old = makeGarment({ type: "playera", colorFamilies: ["negro"], condition: "vieja", createdAt: longAgo, wornDates: ["2026-08-01"] });
    const forgotten = makeGarment({ type: "camisa", colorFamilies: ["blanco"], createdAt: longAgo, wornDates: ["2026-03-01"] });
    const analysis = analyzeDeclutter(closet(old, forgotten), base);
    expect(analysis.tracksWear).toBe(true);
    expect(ids(analysis)).toEqual(expect.arrayContaining([old.id, forgotten.id]));
    expect(ids(analysis)).toHaveLength(2);
    const signal = analysis.candidates.find((candidate) => candidate.garmentId === forgotten.id)!.signals[0];
    expect(describeSignal(signal, { today, nameOf: () => "" })).toBe("No la usas desde hace 9 meses");
  });

  it("si no marcas lo que usas, no juzga por uso (todo saldría 'sin usar')", () => {
    const garments = closet().map((garment) => ({ ...garment, wornDates: [] }));
    const analysis = analyzeDeclutter(garments, base);
    expect(analysis.tracksWear).toBe(false);
    expect(analysis.candidates).toEqual([]);
  });

  it("no juzga por uso a las recién subidas", () => {
    const fresh = makeGarment({ type: "camisa", colorFamilies: ["blanco"], createdAt: new Date(2026, 11, 1) });
    expect(ids(analyzeDeclutter(closet(fresh), base))).not.toContain(fresh.id);
  });

  it("una prenda que no combina con nada de tu clóset es candidata", () => {
    // Formal: ninguna de abajo del clóset (todas casuales) es de una formalidad vecina.
    const tuxShirt = makeGarment({ type: "camisa", formality: "formal", colorFamilies: ["blanco"], createdAt: longAgo, wornDates: ["2026-11-01"] });
    const analysis = analyzeDeclutter(closet(tuxShirt), base);
    const candidate = analysis.candidates.find((item) => item.garmentId === tuxShirt.id);
    expect(candidate?.signals).toContainEqual({ kind: "pocas_combinaciones", matches: 0 });
  });

  it("repetidas: de un básico neutro se vale tener dos; sobra la tercera, la de peor estado", () => {
    const tees = [
      makeGarment({ type: "playera", colorFamilies: ["blanco"], condition: "nueva", createdAt: longAgo, wornDates: [addDays(today, -3)] }),
      makeGarment({ type: "playera", colorFamilies: ["blanco"], condition: "vieja", createdAt: longAgo, wornDates: [addDays(today, -40)] }),
    ];
    const analysis = analyzeDeclutter(closet(...tees), base);
    const worst = analysis.candidates.find((candidate) => candidate.garmentId === tees[1].id);
    expect(worst?.signals).toContainEqual(expect.objectContaining({ kind: "repetida", group: 3 }));
    expect(ids(analysis)).not.toContain(tees[0].id);
  });

  it("favorita, usada hace poco o en varios outfits la protege", () => {
    const avoided = makeGarment({ type: "playera", colorFamilies: ["naranja"], createdAt: longAgo, wornDates: [addDays(today, -45)] });
    const context = { ...base, avoidColors: ["naranja" as const] };
    expect(ids(analyzeDeclutter(closet(avoided), context))).toContain(avoided.id);
    expect(ids(analyzeDeclutter(closet({ ...avoided, favorite: true }), context))).not.toContain(avoided.id);
    expect(ids(analyzeDeclutter(closet({ ...avoided, wornDates: [addDays(today, -3)] }), context))).not.toContain(avoided.id);
    const inOutfits = { ...context, outfits: [{ items: { top: avoided.id, accessories: [] } }, { items: { top: avoided.id, accessories: [] } }] };
    expect(ids(analyzeDeclutter(closet(avoided), inOutfits))).not.toContain(avoided.id);
  });

  it("lo que elegiste conservar no vuelve a salir hasta que pasa el tiempo; las depuradas no se revisan", () => {
    const old = makeGarment({ type: "playera", colorFamilies: ["negro"], condition: "vieja", createdAt: longAgo, wornDates: ["2026-08-01"] });
    const retired = makeGarment({ type: "camisa", colorFamilies: ["rojo"], condition: "vieja", archived: true, retired: { destination: "donar", date: today } });
    const garments = closet(old, retired);
    expect(ids(analyzeDeclutter(garments, { ...base, kept: { [old.id]: addDays(today, -10) } }))).toEqual([]);
    expect(ids(analyzeDeclutter(garments, { ...base, kept: { [old.id]: addDays(today, -KEEP_SNOOZE_DAYS) } }))).toEqual([old.id]);
  });

  it("una prenda vieja siempre se revisa, aunque la uses mucho; al estilista le llega lo que la protege", () => {
    const old = makeGarment({ type: "playera", colorFamilies: ["negro"], condition: "vieja", createdAt: longAgo, wornDates: [addDays(today, -20)] });
    const analysis = analyzeDeclutter(closet(old), { ...base, outfits: [{ items: { top: old.id, accessories: [] } }, { items: { top: old.id, accessories: [] } }] });
    expect(candidatesForStylist(analysis, { today, nameOf: () => "" })).toEqual([
      { id: old.id, signals: ["Está vieja o gastada", "La usaste hace 2 semanas", "Sale en 2 de tus outfits guardados"] },
    ]);
  });

  it("arma lo que se busca en SHEIN", () => {
    expect(goalFromReplacements(["Camisa oxford blanca", " ", "Jeans negros"], 300)).toBe(
      "Reemplazar lo que voy a donar: Camisa oxford blanca, Jeans negros",
    );
    expect(goalFromReplacements([], 300)).toBe("");
  });
});

describe("depuración: lo que devuelve el estilista", () => {
  const item = (id: string, name: string, type: AiCatalogItem["type"]): CatalogEntry => ({
    alias: id,
    category: GARMENT_TYPES[type],
    item: {
      id: `real-${id}`,
      name,
      type,
      formality: "casual",
      seasons: [],
      colors: [],
      colorFamilies: ["negro"],
      pattern: "liso",
      printPlacement: "ninguno",
      fit: null,
      material: null,
      occasions: [],
      styles: [],
      description: "",
      condition: null,
      conditionScore: null,
      favorite: false,
      timesWorn: 0,
      lastWorn: null,
    },
  });
  const entries = [item("p1", "Playera vieja", "playera"), item("p2", "Jeans claros", "jeans"), item("p3", "Tenis", "tenis")];
  const byAlias = new Map(entries.map((entry) => [entry.alias, entry]));
  const replacement = (name: string, colorFamily: AiDeclutter["gaps"][number]["colorFamily"]) => ({
    name,
    type: "playera" as const,
    colorFamily,
    searchQuery: `"${name.toLowerCase()}" p3`,
    why: "Combina con p2.",
  });

  it("solo candidatas reales, una vez; destino solo si se depura; sin ids ni colores que evita", () => {
    const raw: AiDeclutter = {
      summary: "Tu p1 ya dio todo.",
      items: [
        { id: "p1", verdict: "depurar", destination: null, reason: "p1 está gastada.", replacement: replacement("Playera negra de algodón", "negro") },
        { id: "p1", verdict: "conservar", destination: null, reason: "Repetida.", replacement: null },
        { id: "p2", verdict: "conservar", destination: "vender", reason: "Va con p3.", replacement: replacement("No", "negro") },
        { id: "p3", verdict: "depurar", destination: "reciclar", reason: "No es candidata.", replacement: null },
        { id: "p9", verdict: "depurar", destination: "donar", reason: "No existe.", replacement: null },
      ],
      gaps: [replacement("Playera naranja", "naranja"), replacement("Playera negra de algodón", "negro"), replacement("Camisa blanca", "blanco")],
    };
    const result = sanitizeDeclutter(raw, { byAlias, candidateIds: new Set(["real-p1", "real-p2"]), avoidColors: ["naranja"] });
    expect(result.summary).toBe("Tu Playera vieja ya dio todo.");
    expect(result.items).toEqual([
      {
        garmentId: "real-p1",
        verdict: "depurar",
        destination: "donar",
        reason: "Playera vieja está gastada.",
        replacement: { name: "Playera negra de algodón", type: "playera", colorFamily: "negro", searchQuery: "playera negra de algodón", why: "Combina con Jeans claros." },
      },
      { garmentId: "real-p2", verdict: "conservar", destination: null, reason: "Va con Tenis.", replacement: null },
    ]);
    // Sin la naranja (la evita) ni la repetida.
    expect(result.gaps.map((gap) => gap.name)).toEqual(["Camisa blanca"]);
  });
});

describe("prenda depurada", () => {
  it("se lee de Firestore y los datos dañados no rompen la prenda", () => {
    const stored = {
      type: "playera",
      photos: [{ id: "main", path: "p", url: "u", thumbPath: "tp", thumbUrl: "tu", width: 900, height: 1200, view: "frente" }],
      archived: true,
    };
    expect(parseGarment("a", { ...stored, retired: { destination: "regalar", date: "2026-12-21" } })?.retired).toEqual({
      destination: "regalar",
      date: "2026-12-21",
    });
    expect(parseGarment("b", { ...stored, retired: { destination: "tirar", date: "ayer" } })?.retired).toBeNull();
    expect(parseGarment("c", stored)?.retired).toBeNull();
  });
});
