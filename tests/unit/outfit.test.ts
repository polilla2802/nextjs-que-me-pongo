import { describe, expect, it } from "vitest";
import {
  defaultOutfitTitle,
  EMPTY_OUTFIT,
  MAX_ACCESSORIES,
  outfitGarmentIds,
  parseOutfitItems,
  parseSavedOutfit,
  placeInOutfit,
  pruneOutfit,
  removeFromOutfit,
} from "@/lib/schemas/outfit";

const top = { id: "top1", category: "top" as const };
const top2 = { id: "top2", category: "top" as const };
const bottom = { id: "bottom1", category: "bottom" as const };
const dress = { id: "dress1", category: "onepiece" as const };
const shoes = { id: "shoes1", category: "footwear" as const };
const cap = { id: "cap1", category: "headwear" as const };

describe("charola del outfit", () => {
  it("cada prenda va a su lugar y reemplaza la anterior", () => {
    let items = placeInOutfit(EMPTY_OUTFIT, top);
    items = placeInOutfit(items, bottom);
    items = placeInOutfit(items, top2);
    expect(items).toEqual({ top: "top2", bottom: "bottom1", accessories: [] });
  });

  it("una pieza sustituye a arriba + abajo, y viceversa", () => {
    let items = placeInOutfit(placeInOutfit(EMPTY_OUTFIT, top), bottom);
    items = placeInOutfit(items, dress);
    expect(items).toEqual({ onepiece: "dress1", accessories: [] });
    expect(placeInOutfit(items, top)).toEqual({ top: "top1", accessories: [] });
  });

  it("acumula accesorios hasta el máximo, sin repetir", () => {
    let items = EMPTY_OUTFIT;
    for (let index = 0; index < MAX_ACCESSORIES + 2; index += 1) {
      items = placeInOutfit(items, { id: `acc${index}`, category: "accessory" });
    }
    items = placeInOutfit(items, { id: `acc${MAX_ACCESSORIES + 1}`, category: "accessory" });
    expect(items.accessories).toHaveLength(MAX_ACCESSORIES);
    expect(new Set(items.accessories).size).toBe(MAX_ACCESSORIES);
  });

  it("ordena de la cabeza a los pies y quita prendas", () => {
    let items = EMPTY_OUTFIT;
    for (const garment of [shoes, bottom, top, cap, { id: "watch", category: "accessory" as const }]) {
      items = placeInOutfit(items, garment);
    }
    expect(outfitGarmentIds(items)).toEqual(["cap1", "top1", "bottom1", "shoes1", "watch"]);
    expect(outfitGarmentIds(removeFromOutfit(items, "top1"))).toEqual(["cap1", "bottom1", "shoes1", "watch"]);
    expect(outfitGarmentIds(pruneOutfit(items, (id) => id !== "watch" && id !== "cap1"))).toEqual(["top1", "bottom1", "shoes1"]);
  });

  it("parseOutfitItems tolera basura", () => {
    expect(parseOutfitItems(null)).toEqual(EMPTY_OUTFIT);
    expect(parseOutfitItems({ top: 3, bottom: "b", accessories: ["a", "a"] })).toEqual({ bottom: "b", accessories: ["a"] });
  });
});

describe("outfits guardados", () => {
  it("lee el documento de Firestore", () => {
    const outfit = parseSavedOutfit("o1", {
      title: "Cena",
      items: { top: "t", accessories: [] },
      wornDates: ["2026-11-02", "2026-11-01", "mal"],
      createdAt: { toDate: () => new Date(2026, 10, 1) },
    });
    expect(outfit).toMatchObject({ id: "o1", title: "Cena", source: "manual", wornDates: ["2026-11-01", "2026-11-02"] });
    expect(outfit?.createdAt).toBeInstanceOf(Date);
  });

  it("título por defecto con la fecha", () => {
    expect(defaultOutfitTitle("2026-12-01")).toBe("Outfit del 1 de diciembre");
    expect(defaultOutfitTitle("")).toBe("Mi outfit");
  });
});
