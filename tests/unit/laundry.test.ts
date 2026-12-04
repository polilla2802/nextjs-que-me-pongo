import { describe, expect, it } from "vitest";
import { countCombinations, toAiCatalog, toAiCatalogItem, toReviewCatalog } from "@/lib/cabina/catalog";
import { scoreGarment } from "@/lib/cabina/garment-rules";
import { applyFilters, garmentStatuses, parseFilters } from "@/lib/closet/filters";
import { inLaundry, isAvailable, laundryGarments } from "@/lib/closet/laundry";
import { garmentReviewRequestSchema } from "@/lib/schemas/api";
import { parseGarment } from "@/lib/schemas/garment";
import { garmentFingerprint } from "@/lib/schemas/garment-review";
import { buildCombo } from "@/lib/server/garment-review";
import { buildCatalogEntries } from "@/lib/server/outfits";
import { formatGarmentReviewRequest } from "@/lib/server/prompts/garment-review";
import { makeGarment } from "./fixtures";

const today = "2026-12-03";

describe("la lavandería", () => {
  it("se lee de Firestore: las prendas de antes no traen el campo y están limpias", () => {
    const base = { type: "playera", photos: [{ id: "p1", path: "a", url: "b", thumbPath: "c", thumbUrl: "d", width: 1, height: 1 }] };
    expect(parseGarment("g1", { ...base, laundrySince: "2026-12-01" })?.laundrySince).toBe("2026-12-01");
    expect(parseGarment("g1", base)?.laundrySince).toBeNull();
    expect(parseGarment("g1", { ...base, laundrySince: "ayer" })?.laundrySince).toBeNull();
  });

  it("una prenda en la lavandería o archivada no está disponible; la lista va de la más antigua a la más reciente", () => {
    const washing = makeGarment({ id: "w2", laundrySince: "2026-12-02" });
    const older = makeGarment({ id: "w1", laundrySince: "2026-11-30" });
    const archived = makeGarment({ id: "w3", laundrySince: "2026-11-01", archived: true });
    const clean = makeGarment({ id: "c1" });
    expect(inLaundry(washing)).toBe(true);
    expect(isAvailable(washing)).toBe(false);
    expect(isAvailable(clean)).toBe(true);
    expect(isAvailable({ ...clean, archived: true })).toBe(false);
    expect(laundryGarments([clean, washing, archived, older]).map((garment) => garment.id)).toEqual(["w1", "w2"]);
  });

  it("en el clóset se filtra con Estado → En la lavandería", () => {
    const washing = makeGarment({ laundrySince: "2026-12-02" });
    const clean = makeGarment();
    expect(garmentStatuses(washing, today)).toContain("lavanderia");
    expect(garmentStatuses(clean, today)).not.toContain("lavanderia");
    const filters = parseFilters(new URLSearchParams("estado=lavanderia"));
    expect(applyFilters([washing, clean], filters, today)).toEqual([washing]);
  });
});

describe("La Cabina con la lavandería", () => {
  const tee = makeGarment({ id: "a-tee", type: "playera" });
  const jeans = makeGarment({ id: "b-jeans", type: "jeans", laundrySince: "2026-12-02" });
  const shorts = makeGarment({ id: "c-shorts", type: "shorts" });
  const sneakers = makeGarment({ id: "d-tenis", type: "tenis" });

  it("no manda a la IA lo que está en la lavandería", () => {
    expect(toAiCatalog([tee, jeans, shorts, sneakers]).map((item) => item.id)).toEqual(["a-tee", "c-shorts", "d-tenis"]);
  });

  it("cuenta las combinaciones sin la lavandería, y sabe si lo que falta está ahí", () => {
    expect(countCombinations([tee, jeans, shorts, sneakers])).toBe(1); // playera × shorts × tenis
    expect(countCombinations([tee, jeans, shorts, sneakers], { includeLaundry: true })).toBe(2);
    expect(countCombinations([tee, jeans])).toBe(0);
    expect(countCombinations([tee, jeans], { includeLaundry: true })).toBe(1);
  });

  it("el estilista de un outfit no recomienda prendas de la lavandería, pero analiza las del outfit aunque estén ahí", () => {
    const shirt = makeGarment({ id: "e-camisa", type: "camisa", laundrySince: "2026-12-01" });
    const ids = toReviewCatalog([tee, jeans, shorts, sneakers, shirt], { top: "a-tee", bottom: "b-jeans", accessories: [] }).map((item) => item.id);
    expect(ids).toEqual(["a-tee", "b-jeans", "c-shorts", "d-tenis"]);
  });
});

describe("el estilista de una prenda con la lavandería", () => {
  const garments = [
    makeGarment({ id: "a-tee", type: "playera", colorFamilies: ["blanco"] }),
    makeGarment({ id: "b-jeans", type: "jeans", pattern: "mezclilla", colorFamilies: ["azul"], laundrySince: "2026-12-02" }),
    makeGarment({ id: "c-pants", type: "pants", colorFamilies: ["gris"] }),
    makeGarment({ id: "d-tenis", type: "tenis", colorFamilies: ["blanco"] }),
  ];
  const entries = buildCatalogEntries(garments.map(toAiCatalogItem)); // a-tee p1, b-jeans p2, c-pants p3, d-tenis p4
  const byId = new Map(entries.map((entry) => [entry.item.id, entry]));
  const byAlias = new Map(entries.map((entry) => [entry.alias, entry]));
  const target = byId.get("a-tee")!;
  const profile = { styles: [], favoriteColors: [], avoidColors: [] };
  const unavailable = new Set(["b-jeans"]);

  it("lo de la lavandería sigue contando para la calificación de la prenda", () => {
    const check = scoreGarment(target, entries, profile);
    expect(check.partners.find((group) => group.category === "bottom")?.ids.sort()).toEqual(["b-jeans", "c-pants"]);
  });

  it("no arma outfits con prendas de la lavandería", () => {
    const ctx = { byAlias, byId, profile, today, unavailable };
    expect(buildCombo(target, ["p2", "p4"], ctx)).toBeNull(); // sin los jeans queda sin parte de abajo
    expect(buildCombo(target, ["p2", "p3", "p4"], ctx)?.items).toMatchObject({ top: "a-tee", bottom: "c-pants", footwear: "d-tenis" });
    // Sin lavandería, los jeans sí entran.
    expect(buildCombo(target, ["p2", "p4"], { byAlias, byId, profile, today })?.items.bottom).toBe("b-jeans");
  });

  it("el prompt marca qué compañeras están en la lavandería y pide no usarlas", () => {
    const check = scoreGarment(target, entries, profile);
    const prompt = formatGarmentReviewRequest(target, check, byId, { grade: 7, range: { min: 5, max: 8 } }, today, unavailable);
    expect(prompt).toContain("p3 (más p2, en la lavandería)");
    expect(prompt).toContain("- En la lavandería (no las uses en los outfits que propongas): p2");
    expect(formatGarmentReviewRequest(target, check, byId, { grade: 7, range: { min: 5, max: 8 } }, today)).not.toContain("lavandería");
  });

  it("la petición acepta la lista de prendas en la lavandería (y funciona sin ella)", () => {
    const request = {
      garmentId: "a-tee",
      today,
      profile,
      catalog: garments.map(toAiCatalogItem),
    };
    expect(garmentReviewRequestSchema.safeParse(request).success).toBe(true);
    expect(garmentReviewRequestSchema.safeParse({ ...request, unavailableIds: ["b-jeans"] }).success).toBe(true);
  });

  it("las fichas no llevan la lavandería: mandarla a lavar no deja viejo el análisis", () => {
    const clean = makeGarment({ id: "x" });
    const washing = { ...clean, laundrySince: "2026-12-02" };
    expect(toAiCatalogItem(washing)).toEqual(toAiCatalogItem(clean));
    expect(garmentFingerprint(toAiCatalogItem(washing))).toBe(garmentFingerprint(toAiCatalogItem(clean)));
  });
});
