import { describe, expect, it } from "vitest";
import { silhouetteMetrics } from "@/components/cabina/body-silhouette";
import { countCombinations, MAX_COMBINATIONS, toAiCatalog, toAiProfile } from "@/lib/cabina/catalog";
import { aiCatalogItemSchema, outfitsRequestSchema, type AiCatalogItem } from "@/lib/schemas/api";
import { parseSavedOutfit, type AiOutfits } from "@/lib/schemas/outfit";
import { replaceAliases, sanitizeOutfits } from "@/lib/server/outfit-validation";
import { buildCatalogEntries } from "@/lib/server/outfits";
import { formatCatalogLine, formatProfile, formatRequest } from "@/lib/server/prompts/outfits";
import { makeGarment } from "./fixtures";

function item(id: string, type: AiCatalogItem["type"], overrides: Partial<AiCatalogItem> = {}): AiCatalogItem {
  return {
    id,
    name: `Prenda ${id}`,
    type,
    formality: "casual",
    seasons: [],
    colors: ["negro"],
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
    ...overrides,
  };
}

// Orden por id: a-top → p1, b-jeans → p2, c-tenis → p3, d-vestido → p4, e-reloj → p5, f-camisa → p6, g-gorra → p7
const catalog = [
  item("f-camisa", "camisa"),
  item("a-top", "playera"),
  item("c-tenis", "tenis"),
  item("b-jeans", "jeans"),
  item("e-reloj", "reloj"),
  item("d-vestido", "vestido"),
  item("g-gorra", "gorra"),
];
const entries = buildCatalogEntries(catalog);
const byAlias = new Map(entries.map((entry) => [entry.alias, entry]));
const byId = new Map(entries.map((entry) => [entry.item.id, entry]));
const ctx = { byAlias, locked: [], avoidIds: new Set<string>(), previousSignatures: new Set<string>() };

function raw(outfits: Array<Partial<AiOutfits["outfits"][number]>>): AiOutfits {
  return {
    outfits: outfits.map((outfit, index) => ({
      title: `Look ${index + 1}`,
      headwear: null,
      outerwear: null,
      top: null,
      onepiece: null,
      bottom: null,
      footwear: null,
      accessories: [],
      explanation: "Funciona.",
      tips: ["Fájala"],
      ...outfit,
    })),
    missingPieces: [],
    note: null,
  };
}

describe("catálogo para la IA", () => {
  it("asigna ids cortos en orden estable y la categoría según el tipo", () => {
    expect(entries.map((entry) => `${entry.alias}:${entry.item.id}:${entry.category}`)).toEqual([
      "p1:a-top:top",
      "p2:b-jeans:bottom",
      "p3:c-tenis:footwear",
      "p4:d-vestido:onepiece",
      "p5:e-reloj:accessory",
      "p6:f-camisa:top",
      "p7:g-gorra:headwear",
    ]);
  });

  it("cada prenda es una línea compacta con lo importante", () => {
    const line = formatCatalogLine({
      alias: "p9",
      category: "top",
      item: item("x", "sudadera", {
        name: "Sudadera negra",
        seasons: ["invierno"],
        pattern: "grafico",
        printPlacement: "espalda",
        favorite: true,
        timesWorn: 2,
        lastWorn: "2026-11-20",
      }),
    });
    expect(line).toContain("p9 | top · sudadera | Sudadera negra | casual | invierno");
    expect(line).toContain("gráfico o logo en la espalda");
    expect(line).toContain("favorita, usada 2 veces, última vez 2026-11-20");
  });

  it("el perfil se describe sin campos vacíos", () => {
    const text = formatProfile({ styles: ["streetwear"], favoriteColors: [], avoidColors: [], heightCm: 178 });
    expect(text).toContain("Estatura y peso: 178 cm");
    expect(text).toContain("Colores que evita: ninguno");
    expect(text).not.toContain("undefined");
  });

  it("la petición incluye candados, prendas a evitar y outfits ya vistos", () => {
    const text = formatRequest(
      { formality: "semi_casual", season: null, occasion: "cita", notes: "", today: "2026-12-01" },
      { locked: [byId.get("f-camisa")!], avoid: [byId.get("g-gorra")!], previous: [["p1", "p2"]] },
    );
    expect(text).toContain("Formalidad: semi_casual (Semi casual)");
    expect(text).toContain("Temporada: sin preferencia");
    expect(text).toContain("Con candado (van en todos los outfits): p6 (Prenda f-camisa)");
    expect(text).toContain("No usar: p7");
    expect(text).toContain("[p1, p2]");
  });
});

describe("validación de outfits de la IA", () => {
  it("traduce ids cortos, acomoda cada prenda en su lugar y descarta lo inválido", () => {
    const { outfits } = sanitizeOutfits(
      raw([{ top: "P1", bottom: "p2", footwear: "p3", headwear: "p2", accessories: ["p5", "p5", "p1", "p99"] }]),
      ctx,
    );
    expect(outfits).toHaveLength(1);
    expect(outfits[0].items).toEqual({ top: "a-top", bottom: "b-jeans", footwear: "c-tenis", accessories: ["e-reloj"] });
  });

  it("prefiere arriba + abajo si además viene una pieza, y acepta una pieza sola", () => {
    const { outfits } = sanitizeOutfits(raw([{ top: "p1", bottom: "p2", onepiece: "p4" }, { onepiece: "p4", footwear: "p3" }]), ctx);
    expect(outfits.map((outfit) => outfit.items)).toEqual([
      { top: "a-top", bottom: "b-jeans", accessories: [] },
      { onepiece: "d-vestido", footwear: "c-tenis", accessories: [] },
    ]);
  });

  it("descarta outfits incompletos, repetidos o con prendas a evitar", () => {
    const { outfits } = sanitizeOutfits(
      raw([{ top: "p1" }, { top: "p1", bottom: "p2" }, { bottom: "p2", top: "p1" }, { top: "p6", bottom: "p2", headwear: "p7" }]),
      { ...ctx, avoidIds: new Set(["g-gorra"]) },
    );
    expect(outfits.map((outfit) => outfit.items)).toEqual([
      { top: "a-top", bottom: "b-jeans", accessories: [] },
      { top: "f-camisa", bottom: "b-jeans", accessories: [] },
    ]);
  });

  it("las prendas con candado quedan en todos los outfits", () => {
    const { outfits } = sanitizeOutfits(raw([{ top: "p1", bottom: "p2" }, { onepiece: "p4" }]), {
      ...ctx,
      locked: [byId.get("f-camisa")!],
    });
    expect(outfits.map((outfit) => outfit.items.top)).toEqual(["f-camisa"]);
    // El vestido con una camisa forzada queda incompleto (sin abajo) y se descarta.
    expect(outfits).toHaveLength(1);
  });

  it("evita repetir lo que ya vio, salvo que no haya nada más", () => {
    const seen = new Set(["a-top,b-jeans"]);
    const fresh = sanitizeOutfits(raw([{ top: "p1", bottom: "p2" }, { top: "p6", bottom: "p2" }]), { ...ctx, previousSignatures: seen });
    expect(fresh.outfits.map((outfit) => outfit.items.top)).toEqual(["f-camisa"]);
    const onlyRepeats = sanitizeOutfits(raw([{ top: "p1", bottom: "p2" }]), { ...ctx, previousSignatures: seen });
    expect(onlyRepeats.outfits).toHaveLength(1);
  });

  it("cambia ids que se colaron en los textos por el nombre de la prenda", () => {
    expect(replaceAliases("Combina la camisa (p6) con p2.", byAlias)).toBe("Combina la camisa Prenda f-camisa con Prenda b-jeans.");
    const { outfits } = sanitizeOutfits(raw([{ top: "p1", bottom: "p2", title: "Con p3", tips: ["", "Dobla p2"] }]), ctx);
    expect(outfits[0].title).toBe("Con Prenda c-tenis");
    expect(outfits[0].tips).toEqual(["Dobla Prenda b-jeans"]);
  });

  it("máximo 3 outfits y 3 prendas faltantes sin repetir", () => {
    const many = raw([
      { top: "p1", bottom: "p2" },
      { top: "p6", bottom: "p2" },
      { onepiece: "p4" },
      { onepiece: "p4", footwear: "p3" },
    ]);
    many.missingPieces = ["Zapatos de vestir", "zapatos de vestir", "Saco azul", "Corbata", "Cinturón"].map((description) => ({
      category: "accessory" as const,
      description,
    }));
    const result = sanitizeOutfits(many, ctx);
    expect(result.outfits).toHaveLength(3);
    expect(result.missingPieces.map((piece) => piece.description)).toEqual(["Zapatos de vestir", "Saco azul", "Corbata"]);
  });
});

describe("La Cabina en el cliente", () => {
  it("arma el catálogo sin archivadas, en orden y válido para la API", () => {
    const garments = [
      makeGarment({ id: "z", type: "jeans", wornDates: ["2026-11-01", "2026-11-20"] }),
      makeGarment({ id: "a", type: "playera", archived: true }),
      makeGarment({ id: "m", type: "playera", styles: ["casual", "urbano", "streetwear"] }),
    ];
    const result = toAiCatalog(garments);
    expect(result.map((garment) => garment.id)).toEqual(["m", "z"]);
    expect(result[1]).toMatchObject({ timesWorn: 2, lastWorn: "2026-11-20" });
    for (const garment of result) expect(aiCatalogItemSchema.safeParse(garment).success).toBe(true);
  });

  it("el perfil para la IA lleva la edad y no el año de nacimiento", () => {
    const profile = toAiProfile({ birthYear: 1996, heightCm: 178, styles: ["casual"] }, new Date(2026, 11, 1));
    expect(profile).toMatchObject({ age: 30, heightCm: 178, styles: ["casual"], favoriteColors: [], avoidColors: [] });
    expect(profile).not.toHaveProperty("birthYear");
  });

  it("la petición completa pasa la validación del servidor", () => {
    const request = {
      formality: "casual",
      season: "invierno",
      occasion: null,
      notes: " ",
      today: "2026-12-01",
      lockedIds: [],
      avoidIds: [],
      previous: [],
      profile: toAiProfile({}, new Date()),
      catalog: toAiCatalog([makeGarment({ type: "playera" }), makeGarment({ type: "jeans" })]),
    };
    expect(outfitsRequestSchema.safeParse(request).success).toBe(true);
    expect(outfitsRequestSchema.safeParse({ ...request, catalog: [] }).success).toBe(false);
  });

  it("cuenta combinaciones y se queda en el tope de la pantalla", () => {
    const closet = [
      ...Array.from({ length: 3 }, () => makeGarment({ type: "playera" })),
      ...Array.from({ length: 2 }, () => makeGarment({ type: "jeans" })),
      makeGarment({ type: "tenis" }),
      makeGarment({ type: "chamarra" }),
    ];
    // (3 × 2) × 1 calzado × (1 chamarra + 1) = 12
    expect(countCombinations(closet)).toBe(12);
    expect(countCombinations([makeGarment({ type: "playera" })])).toBe(0);
    const huge = Array.from({ length: 400 }, (_, index) => makeGarment({ type: index % 2 ? "playera" : "pantalon" }));
    expect(countCombinations([...huge, ...Array.from({ length: 50 }, () => makeGarment({ type: "reloj" }))])).toBeLessThanOrEqual(MAX_COMBINATIONS);
  });

  it("la silueta crece con la estatura y se ensancha con el peso", () => {
    const small = silhouetteMetrics({ heightCm: 150, weightKg: 50 });
    const tall = silhouetteMetrics({ heightCm: 200, weightKg: 120 });
    expect(small.scale).toBeLessThan(tall.scale);
    expect(tall.scale).toBeLessThanOrEqual(1.12);
    expect(tall.waist).toBeGreaterThan(small.waist);
    const shoulders = silhouetteMetrics({ bodyShape: "triangulo_invertido" });
    expect(shoulders.shoulders).toBeGreaterThan(silhouetteMetrics({}).shoulders);
  });

  it("los outfits guardados de la cabina conservan para qué se pidieron", () => {
    const outfit = parseSavedOutfit("o", {
      title: "Cita casual",
      items: { top: "t", bottom: "b", accessories: [] },
      source: "cabina",
      formality: "semi_casual",
      occasion: "cita",
      season: "otoño",
      explanation: "Funciona porque…",
      tips: ["Fájala", 3],
    });
    expect(outfit).toMatchObject({ source: "cabina", formality: "semi_casual", occasion: "cita", season: null, tips: ["Fájala"] });
  });
});
