import { describe, expect, it } from "vitest";
import {
  activeChips,
  applyFilters,
  clearAllFilters,
  EMPTY_FILTERS,
  facetCounts,
  facetOptions,
  filtersToSearch,
  matchesQuery,
  parseFilters,
  scopeTitle,
  sortGarments,
  toggleFacet,
} from "@/lib/closet/filters";
import { makeGarment } from "./fixtures";

const TODAY = "2026-12-01";
const params = (search: string) => new URLSearchParams(search);

describe("filtros en la URL", () => {
  it("lee listas separadas por coma e ignora valores desconocidos", () => {
    const filters = parseFilters(params("color=negro,azul,fucsia&tipo=camisa&orden=mas_usadas&q=%20vino%20"));
    expect(filters.color).toEqual(["negro", "azul"]);
    expect(filters.tipo).toEqual(["camisa"]);
    expect(filters.orden).toBe("mas_usadas");
    expect(filters.q).toBe("vino");
  });

  it("acepta parámetros repetidos y normaliza tallas", () => {
    const filters = parseFilters(params("talla=m&talla=32,m&orden=inventado"));
    expect(filters.talla).toEqual(["M", "32"]);
    expect(filters.orden).toBe("recomendados");
  });

  it("escribe un query canónico, legible y sin valores por defecto", () => {
    const filters = { ...EMPTY_FILTERS, color: ["azul" as const, "negro" as const], q: "sudadera negra" };
    expect(filtersToSearch(filters)).toBe("q=sudadera%20negra&color=negro,azul");
    expect(filtersToSearch(EMPTY_FILTERS)).toBe("");
  });

  it("ida y vuelta conserva los filtros", () => {
    const search = "categoria=top&color=negro,blanco&temporada=todo_el_ano&talla=M,L&estado=favoritas&orden=recientes";
    expect(filtersToSearch(parseFilters(params(search)))).toBe(search);
  });

  it("toggleFacet agrega y quita en el orden de la tienda", () => {
    let filters = toggleFacet(EMPTY_FILTERS, "color", "azul");
    filters = toggleFacet(filters, "color", "negro");
    expect(filters.color).toEqual(["negro", "azul"]);
    expect(toggleFacet(filters, "color", "negro").color).toEqual(["azul"]);
  });

  it("limpiar todo conserva el orden elegido", () => {
    const filters = { ...EMPTY_FILTERS, color: ["negro" as const], q: "x", orden: "mas_usadas" as const };
    expect(clearAllFilters(filters)).toEqual({ ...EMPTY_FILTERS, orden: "mas_usadas" });
  });
});

describe("coincidencias", () => {
  const camisaBlanca = makeGarment({ type: "camisa", colorFamilies: ["blanco"], formality: "formal", name: "Camisa Oxford blanca" });
  const sudaderaNegra = makeGarment({ type: "sudadera", colorFamilies: ["negro"], seasons: ["invierno"], name: "Sudadera con gorro" });
  const jeansAzul = makeGarment({ type: "jeans", colorFamilies: ["azul"], favorite: true, size: "32" });
  const archivada = makeGarment({ type: "playera", colorFamilies: ["negro"], archived: true });
  const all = [camisaBlanca, sudaderaNegra, jeansAzul, archivada];

  it("dentro de un filtro basta una opción; entre filtros, todas", () => {
    const filters = { ...EMPTY_FILTERS, color: ["negro" as const, "blanco" as const], categoria: ["top" as const] };
    expect(applyFilters(all, filters, TODAY).map((g) => g.id).sort()).toEqual([camisaBlanca.id, sudaderaNegra.id].sort());
  });

  it("las archivadas solo aparecen al pedirlas", () => {
    expect(applyFilters(all, EMPTY_FILTERS, TODAY)).not.toContain(archivada);
    const onlyArchived = applyFilters(all, { ...EMPTY_FILTERS, estado: ["archivadas"] }, TODAY);
    expect(onlyArchived).toEqual([archivada]);
  });

  it("sin temporada cuenta como todo el año", () => {
    const filters = { ...EMPTY_FILTERS, temporada: ["todo_el_ano" as const] };
    expect(applyFilters(all, filters, TODAY)).not.toContain(sudaderaNegra);
    expect(applyFilters(all, filters, TODAY)).toContain(camisaBlanca);
  });

  it("la búsqueda ignora acentos, plurales y género", () => {
    expect(matchesQuery(camisaBlanca, "camisas")).toBe(true);
    expect(matchesQuery(sudaderaNegra, "SUDADERA negra")).toBe(true);
    expect(matchesQuery(camisaBlanca, "oxford rojo")).toBe(false);
    expect(matchesQuery(camisaBlanca, "form")).toBe(true);
  });

  it("los conteos respetan los demás filtros pero no el propio", () => {
    const filters = { ...EMPTY_FILTERS, color: ["negro" as const] };
    const counts = facetCounts(all, filters, TODAY);
    // Color: cuenta como si no hubiera filtro de color (sin la archivada).
    expect(counts.color.get("negro")).toBe(1);
    expect(counts.color.get("azul")).toBe(1);
    // Tipo: solo entre las negras.
    expect(counts.tipo.get("sudadera")).toBe(1);
    expect(counts.tipo.get("camisa")).toBeUndefined();
    // Archivadas se cuentan aunque no estén en el alcance.
    expect(counts.estado.get("archivadas")).toBe(1);
  });

  it("facetOptions oculta opciones vacías salvo las marcadas", () => {
    const filters = { ...EMPTY_FILTERS, color: ["morado" as const] };
    const options = facetOptions("color", facetCounts(all, filters, TODAY), filters);
    expect(options.find((option) => option.value === "morado")).toMatchObject({ count: 0, checked: true });
    expect(options.find((option) => option.value === "rosa")).toBeUndefined();
  });

  it("chips activos y título de la sección", () => {
    const filters = { ...EMPTY_FILTERS, tipo: ["camisa" as const], q: "oxford" };
    expect(activeChips(filters).map((chip) => chip.label)).toEqual(["“oxford”", "Camisas"]);
    expect(scopeTitle(filters)).toBe("Camisas");
    expect(scopeTitle(EMPTY_FILTERS)).toBeNull();
  });
});

describe("orden", () => {
  const vieja = makeGarment({ createdAt: new Date(2026, 0, 1) });
  const nueva = makeGarment({ createdAt: new Date(2026, 10, 30) });
  const usada = makeGarment({ createdAt: new Date(2026, 5, 1), wornDates: ["2026-11-01", "2026-11-20"], priceMXN: 600 });
  const favorita = makeGarment({ createdAt: new Date(2026, 2, 1), favorite: true, priceMXN: 300 });
  const guardando = makeGarment({ createdAt: null });
  const list = [vieja, nueva, usada, favorita, guardando];

  it("recomendados: favoritas primero, luego las más nuevas", () => {
    expect(sortGarments(list, "recomendados").map((g) => g.id)).toEqual([favorita, guardando, nueva, usada, vieja].map((g) => g.id));
  });

  it("más usadas y menos usadas", () => {
    expect(sortGarments(list, "mas_usadas")[0]).toBe(usada);
    expect(sortGarments(list, "menos_usadas").at(-1)).toBe(usada);
  });

  it("costo por uso: las caras y poco usadas arriba, sin precio al final", () => {
    // favorita: $300 / 1 (nunca usada) = 300; usada: $600 / 2 = 300 → desempata la más nueva.
    const sorted = sortGarments(list, "costo_por_uso");
    expect(sorted.slice(0, 2).map((g) => g.id)).toEqual([usada, favorita].map((g) => g.id));
    expect(sorted.slice(2)).not.toContain(usada);
  });
});
