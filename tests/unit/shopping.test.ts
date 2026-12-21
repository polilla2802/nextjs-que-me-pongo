import { describe, expect, it } from "vitest";
import type { AiCatalogItem } from "@/lib/schemas/api";
import {
  canTryOnSuggestion,
  formatPriceRange,
  goalFromMissingPieces,
  parseShoppingList,
  shoppingRequestSchema,
  shoppingTotal,
  type AiShopping,
} from "@/lib/schemas/shopping";
import { parseTryOn } from "@/lib/schemas/tryon";
import { buildCatalogEntries } from "@/lib/server/outfits";
import { formatShoppingContext, formatShoppingRequest } from "@/lib/server/prompts/shopping";
import { sanitizeShopping } from "@/lib/server/shopping-validation";
import { buildSheinSearchUrl, SHEIN_SITE, sheinSearchQuery } from "@/lib/shein";

function item(id: string, type: AiCatalogItem["type"], name = `Prenda ${id}`): AiCatalogItem {
  return {
    id,
    name,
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
  };
}

// Orden por id: a-jeans → p1, b-playera → p2, c-tenis → p3
const entries = buildCatalogEntries([item("c-tenis", "tenis"), item("a-jeans", "jeans", "Jeans azul oscuro"), item("b-playera", "playera")]);
const byAlias = new Map(entries.map((entry) => [entry.alias, entry]));

type RawSuggestion = AiShopping["suggestions"][number];

function suggestion(overrides: Partial<RawSuggestion> = {}): RawSuggestion {
  return {
    name: "Camisa oxford blanca",
    type: "camisa",
    formality: "semi_casual",
    colorFamily: "blanco",
    colorName: "blanco",
    why: "Le da un toque más arreglado a tus jeans.",
    fit: "Regular, con la manga al hueso de la muñeca.",
    size: "M",
    priceMinMXN: 250,
    priceMaxMXN: 400,
    searchQuery: "camisa oxford blanca",
    pairsWith: [],
    priority: "alta",
    ...overrides,
  };
}

describe("links de SHEIN", () => {
  it("arma la búsqueda de shein.com.mx con la sección de la persona", () => {
    expect(buildSheinSearchUrl("camisa oxford blanca", "hombre")).toBe(`${SHEIN_SITE}/pdsearch/camisa%20oxford%20blanca%20hombre/`);
    expect(buildSheinSearchUrl("vestido midi floral", "mujer")).toBe(`${SHEIN_SITE}/pdsearch/vestido%20midi%20floral%20mujer/`);
  });

  it("sin sección (compra de ambas o no la dijo) no agrega nada", () => {
    expect(sheinSearchQuery("tenis blancos", "ambas")).toBe("tenis blancos");
    expect(sheinSearchQuery("tenis blancos", null)).toBe("tenis blancos");
    expect(sheinSearchQuery("tenis blancos")).toBe("tenis blancos");
  });

  it("no repite la sección si la búsqueda ya la trae", () => {
    expect(sheinSearchQuery("Saco azul para hombre", "hombre")).toBe("Saco azul para hombre");
    expect(sheinSearchQuery("blusa de dama", "mujer")).toBe("blusa de dama");
  });

  it("limpia espacios y los signos que romperían la ruta", () => {
    expect(sheinSearchQuery("  jeans   rectos / azul?  ", null)).toBe("jeans rectos azul");
    expect(buildSheinSearchUrl("100% algodón & lino", null)).toBe(`${SHEIN_SITE}/pdsearch/100%20algod%C3%B3n%20lino/`);
  });

  it("sin búsqueda manda a la portada", () => {
    expect(buildSheinSearchUrl("   ", "hombre")).toBe(`${SHEIN_SITE}/`);
  });
});

describe("la lista que arma la IA", () => {
  it("traduce los ids del clóset, quita los que no existen y los textos no llevan ids", () => {
    const { suggestions, summary } = sanitizeShopping(
      { summary: "Con p1 te falta algo arriba.", suggestions: [suggestion({ pairsWith: ["p1", "P3", "p1", "p99"], why: "Va con p1." })] },
      byAlias,
    );
    expect(suggestions[0].pairsWith).toEqual(["a-jeans", "c-tenis"]);
    expect(suggestions[0].why).toBe("Va con Jeans azul oscuro.");
    expect(summary).toBe("Con Jeans azul oscuro te falta algo arriba.");
  });

  it("da ids s1, s2… y la categoría según el tipo", () => {
    const { suggestions } = sanitizeShopping(
      { summary: "", suggestions: [suggestion(), suggestion({ name: "Tenis blancos de piel", type: "tenis" })] },
      byAlias,
    );
    expect(suggestions.map((entry) => [entry.id, entry.category])).toEqual([
      ["s1", "top"],
      ["s2", "footwear"],
    ]);
  });

  it("no repite prendas con el mismo nombre y se queda con 8 como máximo", () => {
    const many = Array.from({ length: 12 }, (_, index) => suggestion({ name: `Prenda ${index % 10}` }));
    const { suggestions } = sanitizeShopping({ summary: "", suggestions: [suggestion({ name: "prenda 0" }), ...many] }, byAlias);
    expect(suggestions).toHaveLength(8);
    expect(new Set(suggestions.map((entry) => entry.name.toLowerCase())).size).toBe(8);
  });

  it("los precios quedan en decenas, en orden y sin valores absurdos", () => {
    const list = sanitizeShopping(
      {
        summary: "",
        suggestions: [
          suggestion({ name: "A", priceMinMXN: 455, priceMaxMXN: 249 }),
          suggestion({ name: "B", priceMinMXN: 0, priceMaxMXN: 380 }),
          suggestion({ name: "C", priceMinMXN: -5, priceMaxMXN: Number.NaN }),
          suggestion({ name: "D", priceMinMXN: 300, priceMaxMXN: 900_000 }),
        ],
      },
      byAlias,
    ).suggestions.map((entry) => [entry.priceMinMXN, entry.priceMaxMXN]);
    expect(list).toEqual([
      [250, 460],
      [380, 380],
      [null, null],
      [300, 300],
    ]);
  });

  it("la búsqueda no lleva ids ni comillas; si viene vacía usa el nombre", () => {
    const { suggestions } = sanitizeShopping(
      {
        summary: "",
        suggestions: [suggestion({ searchQuery: '"camisa" blanca p2' }), suggestion({ name: "Chamarra de mezclilla", type: "chamarra", searchQuery: "  " })],
      },
      byAlias,
    );
    expect(suggestions[0].searchQuery).toBe("camisa blanca");
    expect(suggestions[1].searchQuery).toBe("Chamarra de mezclilla");
  });

  it("los accesorios no se prueban; lo demás sí", () => {
    expect(canTryOnSuggestion({ category: "accessory" })).toBe(false);
    expect(canTryOnSuggestion({ category: "footwear" })).toBe(true);
  });
});

describe("la petición y el prompt", () => {
  const base = {
    goal: "Ropa para el trabajo",
    budgetMXN: null,
    today: "2026-12-03",
    profile: { styles: [], favoriteColors: [], avoidColors: [] },
    sizes: { top: "M" as const, waistIn: 32, shoeMx: 27 },
    maxPricePerItemMXN: 400,
    catalog: [],
  };

  it("acepta un clóset vacío (se sugieren básicos) y pide qué buscas", () => {
    expect(shoppingRequestSchema.safeParse(base).success).toBe(true);
    expect(shoppingRequestSchema.safeParse({ ...base, goal: "  " }).success).toBe(false);
    expect(shoppingRequestSchema.safeParse({ ...base, budgetMXN: 10 }).success).toBe(false);
  });

  it("el contexto lleva las tallas, el tope por prenda y el clóset", () => {
    const context = formatShoppingContext(base.profile, base.sizes, 400, entries);
    expect(context).toContain("- Tallas: playera M; pantalón cintura 32 in; calzado 27 MX");
    expect(context).toContain("- Presupuesto máximo por prenda: $400 MXN");
    expect(context).toContain("CLÓSET (3 prendas;");
    expect(formatShoppingContext(base.profile, {}, null, [])).toContain("CLÓSET: vacío");
  });

  it("la petición dice qué busca y el presupuesto de la lista", () => {
    expect(formatShoppingRequest({ ...base, budgetMXN: 1500 })).toContain("- Presupuesto para toda la lista: $1500 MXN");
    expect(formatShoppingRequest(base)).toContain("sin límite");
  });

  it("lo que le faltó a La Cabina se vuelve lo que buscas", () => {
    expect(goalFromMissingPieces(["Zapatos de vestir cafés", " ", "Saco azul marino"])).toBe("Me faltan: Zapatos de vestir cafés, Saco azul marino");
    expect(goalFromMissingPieces([])).toBe("");
  });
});

describe("listas guardadas", () => {
  it("lee la lista, salta las sugerencias dañadas y deriva la categoría", () => {
    const list = parseShoppingList("l1", {
      goal: "Para el frío",
      budgetMXN: 1500,
      summary: "Te faltan capas.",
      suggestions: [
        { id: "s1", name: "Chamarra acolchada negra", type: "chamarra", priceMinMXN: 500, priceMaxMXN: 800, pairsWith: ["a", 3, "b"] },
        { id: "s2", name: "Sin tipo" },
        { id: "s3", name: "Bufanda gris", type: "bufanda", priority: "urgente" },
      ],
      photos: { s1: { path: "p", url: "u", thumbPath: "tp", thumbUrl: "tu", width: 900, height: 1200 }, s3: { url: "falta todo" } },
      createdAt: { toDate: () => new Date(2026, 11, 3) },
    });
    expect(list?.suggestions.map((entry) => [entry.id, entry.category, entry.priority])).toEqual([
      ["s1", "outerwear", "media"],
      ["s3", "accessory", "media"],
    ]);
    expect(list?.suggestions[0].pairsWith).toEqual(["a", "b"]);
    expect(Object.keys(list?.photos ?? {})).toEqual(["s1"]);
    expect(list?.createdAt).toEqual(new Date(2026, 11, 3));
  });

  it("suma los precios de la lista (solo los que tienen precio)", () => {
    expect(
      shoppingTotal([
        { priceMinMXN: 200, priceMaxMXN: 350 },
        { priceMinMXN: null, priceMaxMXN: null },
        { priceMinMXN: 500, priceMaxMXN: 800 },
      ]),
    ).toEqual({ min: 700, max: 1150, priced: 2 });
    const mxn = (amount: number) => `$${amount}`;
    expect(formatPriceRange(250, 400, mxn)).toBe("$250–$400");
    expect(formatPriceRange(300, 300, mxn)).toBe("$300");
  });

  it("el try-on de un producto guarda su lista y no tiene outfit", () => {
    const image = { path: "p", url: "u", thumbPath: "tp", thumbUrl: "tu", width: 1, height: 1 };
    const record = parseTryOn("t1", {
      outfitId: null,
      product: { listId: "l1", suggestionId: "s2", name: "Camisa oxford" },
      source: "shein",
      image,
    });
    expect(record?.product).toEqual({ listId: "l1", suggestionId: "s2", name: "Camisa oxford" });
    expect(record?.source).toBe("shein");
    expect(record?.outfitId).toBeNull();
    // Los de antes no traen producto.
    expect(parseTryOn("t2", { outfitId: "o1", image })?.product).toBeNull();
  });
});
