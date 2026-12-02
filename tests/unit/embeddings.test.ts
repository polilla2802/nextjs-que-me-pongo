import { describe, expect, it } from "vitest";
import { affineIdsByCategory, describeCabinaSearch } from "@/lib/cabina/affinity";
import {
  cosineSimilarity,
  decodeEmbedding,
  embeddingIsCurrent,
  encodeEmbedding,
  FASHION_EMBEDDING_VERSION,
  rankBySimilarity,
} from "@/lib/embeddings";
import { embeddingRequestSchema, outfitsRequestSchema, type AiCatalogItem } from "@/lib/schemas/api";
import { parseGarment } from "@/lib/schemas/garment";
import { buildCatalogEntries } from "@/lib/server/outfits";
import { formatRequest } from "@/lib/server/prompts/outfits";

/** Vector pseudoaleatorio estable (para no depender del modelo en las pruebas unitarias). */
function vector(seed: number, dims = 768): number[] {
  let state = seed;
  return Array.from({ length: dims }, () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648 - 0.5;
  });
}

function normalized(values: number[]): Float32Array {
  const norm = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
  return Float32Array.from(values, (value) => value / norm);
}

describe("huellas de estilo: guardar y comparar", () => {
  it("se guardan en 8 bits (~1 KB) sin perder casi nada al comparar", () => {
    const a = vector(1);
    const b = vector(1).map((value, index) => value + (index % 7 === 0 ? 0.2 : 0)); // parecida
    const encoded = encodeEmbedding(a);
    expect(encoded.length).toBeLessThan(1100);
    const decodedA = decodeEmbedding(encoded)!;
    const decodedB = decodeEmbedding(encodeEmbedding(b))!;
    expect(cosineSimilarity(decodedA, decodedA)).toBeCloseTo(1, 5);
    expect(Math.abs(cosineSimilarity(decodedA, decodedB) - cosineSimilarity(normalized(a), normalized(b)))).toBeLessThan(0.01);
  });

  it("una huella dañada o vacía no se usa", () => {
    expect(decodeEmbedding("no es base64 ¿?")).toBeNull();
    expect(decodeEmbedding("")).toBeNull();
    expect(decodeEmbedding(btoa("\0\0\0"))).toBeNull();
  });

  it("solo vale si es del modelo actual y de la foto principal de ahora", () => {
    const stored = { version: FASHION_EMBEDDING_VERSION, photoId: "main", vector: encodeEmbedding(vector(2)) };
    expect(embeddingIsCurrent(stored, "main")).toBe(true);
    expect(embeddingIsCurrent(stored, "otra-foto")).toBe(false);
    expect(embeddingIsCurrent({ ...stored, version: "patrickjohncyh/fashion-clip@fp32" }, "main")).toBe(false);
    expect(embeddingIsCurrent(null, "main")).toBe(false);
  });

  it("ordena de más a menos parecida y salta las que no tienen huella", () => {
    const query = normalized(vector(3));
    const near = normalized(vector(3).map((value, index) => value + (index % 5 === 0 ? 0.1 : 0)));
    const far = normalized(vector(99));
    const vectors = new Map([
      ["far", far],
      ["near", near],
    ]);
    const ranked = rankBySimilarity(query, ["far", "none", "near"], (id) => vectors.get(id));
    expect(ranked.map((entry) => entry.item)).toEqual(["near", "far"]);
  });
});

describe("La Cabina con huellas de estilo", () => {
  it("toma las prendas más afines de cada categoría (las categorías van en el orden de su prenda más afín)", () => {
    const query = normalized(vector(10));
    const close = (seed: number) => normalized(vector(10).map((value, index) => value + (index % seed === 0 ? 0.3 : 0)));
    const garments = [
      { id: "top-lejos", category: "top" as const },
      { id: "top-cerca", category: "top" as const },
      { id: "abajo", category: "bottom" as const },
      { id: "sin-huella", category: "bottom" as const },
    ];
    const vectors = new Map([
      ["top-lejos", normalized(vector(77))],
      ["top-cerca", close(3)],
      ["abajo", close(4)],
    ]);
    // "abajo" quedó más cerca que "top-cerca"; "top-lejos" entra solo si caben más por categoría.
    expect(affineIdsByCategory(query, garments, vectors, 1)).toEqual(["abajo", "top-cerca"]);
    expect(affineIdsByCategory(query, garments, vectors, 4)).toEqual(["abajo", "top-cerca", "top-lejos"]);
  });

  it("describe la petición para la búsqueda (el servidor la traduce)", () => {
    expect(describeCabinaSearch({ formality: "semi_formal", season: "invierno", occasion: "cena" }, "  algo  elegante ")).toBe(
      "Outfit semi formal para cena de invierno. algo elegante",
    );
    expect(describeCabinaSearch({ formality: "casual", season: null, occasion: null }, "")).toBe("Outfit casual");
  });

  it("Sonnet recibe las afines agrupadas por categoría y la petición acepta mandarlas o no", () => {
    const item = (id: string, type: AiCatalogItem["type"]): AiCatalogItem => ({
      id,
      name: id,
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
      favorite: false,
      timesWorn: 0,
      lastWorn: null,
    });
    const entries = buildCatalogEntries([item("a", "playera"), item("b", "jeans"), item("c", "camisa")]);
    const text = formatRequest(
      { formality: "casual", season: null, occasion: null, notes: "", today: "2026-12-02" },
      { locked: [], avoid: [], previous: [], affine: [entries[2], entries[0], entries[1]] },
    );
    expect(text).toContain("- Más afines a la petición por su foto (de más a menos): p3, p1 (top); p2 (bottom)");
    expect(formatRequest({ formality: "casual", season: null, occasion: null, notes: "", today: "2026-12-02" }, { locked: [], avoid: [], previous: [] })).not.toContain(
      "afines",
    );
    const base = {
      formality: "casual",
      season: null,
      occasion: null,
      notes: "",
      today: "2026-12-02",
      lockedIds: [],
      avoidIds: [],
      previous: [],
      profile: { styles: [], favoriteColors: [], avoidColors: [] },
      catalog: [item("a", "playera")],
    };
    expect(outfitsRequestSchema.safeParse(base).success).toBe(true);
    expect(outfitsRequestSchema.safeParse({ ...base, affinity: ["a"] }).success).toBe(true);
  });
});

describe("pedir y guardar huellas", () => {
  it("la petición es una foto del Storage o una búsqueda corta", () => {
    expect(embeddingRequestSchema.safeParse({ kind: "image", url: "https://firebasestorage.googleapis.com/v0/b/x/o/y" }).success).toBe(true);
    expect(embeddingRequestSchema.safeParse({ kind: "text", text: "algo elegante para una cena" }).success).toBe(true);
    expect(embeddingRequestSchema.safeParse({ kind: "text", text: "   " }).success).toBe(false);
    expect(embeddingRequestSchema.safeParse({ kind: "text", text: "x".repeat(201) }).success).toBe(false);
    expect(embeddingRequestSchema.safeParse({ kind: "image", url: "no es url" }).success).toBe(false);
  });

  it("la prenda guarda su huella y una huella rara se ignora sin tirar la prenda", () => {
    const photo = { id: "main", path: "p", url: "u", thumbPath: "tp", thumbUrl: "tu", width: 10, height: 10, view: "frente" };
    const embedding = { version: FASHION_EMBEDDING_VERSION, photoId: "main", vector: encodeEmbedding(vector(5)) };
    expect(parseGarment("g", { name: "Playera", type: "playera", photos: [photo], embedding })?.embedding).toEqual(embedding);
    const broken = parseGarment("g", { name: "Playera", type: "playera", photos: [photo], embedding: { version: 3 } });
    expect(broken?.embedding).toBeNull();
    expect(broken?.name).toBe("Playera");
  });
});
