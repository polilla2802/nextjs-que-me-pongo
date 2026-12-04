/**
 * Filtros y orden de la tienda del clóset. Funciones puras: viven en la URL
 * (/closet?color=negro,azul&formalidad=casual&orden=mas_usadas) y se aplican
 * en el navegador sobre las prendas que ya cargó Firestore.
 */
import {
  COLOR_FAMILIES,
  COLOR_FAMILY_INFO,
  FORMALITIES,
  FORMALITY_LABELS,
  GARMENT_CATEGORIES,
  GARMENT_CATEGORY_LABELS,
  GARMENT_TYPE_KEYS,
  GARMENT_TYPE_LABELS,
  GARMENT_TYPE_NAMES,
  LETTER_SIZES,
  OCCASION_LABELS,
  OCCASIONS,
  SEASON_LABELS,
  SEASONS,
  STYLE_LABELS,
  STYLES,
  type ColorFamily,
  type Formality,
  type GarmentCategory,
  type GarmentType,
  type Occasion,
  type Style,
} from "@/lib/schemas/enums";
import { normalizeSize, PATTERN_LABELS, type Garment } from "@/lib/schemas/garment";
import { inLaundry } from "./laundry";
import { isUnused, lastWornDate, timesWorn } from "./stats";

export const SEASON_FILTERS = [...SEASONS, "todo_el_ano"] as const;
export type SeasonFilter = (typeof SEASON_FILTERS)[number];
export const SEASON_FILTER_LABELS: Readonly<Record<SeasonFilter, string>> = { ...SEASON_LABELS, todo_el_ano: "Todo el año" };

export const STATUS_FILTERS = ["favoritas", "nunca_usadas", "sin_usar", "lavanderia", "archivadas"] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];
export const STATUS_FILTER_LABELS: Readonly<Record<StatusFilter, string>> = {
  favoritas: "Favoritas",
  nunca_usadas: "Nunca usadas",
  sin_usar: "Sin usar en 30 días",
  lavanderia: "En la lavandería",
  archivadas: "Archivadas",
};

export const SORT_KEYS = ["recomendados", "recientes", "mas_usadas", "menos_usadas", "costo_por_uso"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export const SORT_LABELS: Readonly<Record<SortKey, string>> = {
  recomendados: "Recomendados",
  recientes: "Más recientes",
  mas_usadas: "Más usadas",
  menos_usadas: "Menos usadas",
  costo_por_uso: "Mayor costo por uso",
};

export const FACET_KEYS = ["categoria", "tipo", "color", "formalidad", "temporada", "talla", "estilo", "ocasion", "estado"] as const;
export type FacetKey = (typeof FACET_KEYS)[number];
export const FACET_LABELS: Readonly<Record<FacetKey, string>> = {
  categoria: "Categoría",
  tipo: "Tipo",
  color: "Color",
  formalidad: "Formalidad",
  temporada: "Temporada",
  talla: "Talla",
  estilo: "Estilo",
  ocasion: "Ocasión",
  estado: "Estado",
};

type FacetValue = {
  categoria: GarmentCategory;
  tipo: GarmentType;
  color: ColorFamily;
  formalidad: Formality;
  temporada: SeasonFilter;
  talla: string;
  estilo: Style;
  ocasion: Occasion;
  estado: StatusFilter;
};

export type ClosetFilters = { q: string; orden: SortKey } & { [K in FacetKey]: FacetValue[K][] };

export const EMPTY_FILTERS: ClosetFilters = {
  q: "",
  orden: "recomendados",
  categoria: [],
  tipo: [],
  color: [],
  formalidad: [],
  temporada: [],
  talla: [],
  estilo: [],
  ocasion: [],
  estado: [],
};

/** Opciones válidas de cada filtro, en el orden en que se muestran (la talla es texto libre). */
const FACET_OPTIONS: { [K in Exclude<FacetKey, "talla">]: ReadonlyArray<FacetValue[K]> } = {
  categoria: GARMENT_CATEGORIES,
  tipo: GARMENT_TYPE_KEYS,
  color: COLOR_FAMILIES,
  formalidad: FORMALITIES,
  temporada: SEASON_FILTERS,
  estilo: STYLES,
  ocasion: OCCASIONS,
  estado: STATUS_FILTERS,
};

// ── URL ─────────────────────────────────────────────────────────────────────

type SearchParamsLike = { get(name: string): string | null; getAll(name: string): string[] };

function readList(params: SearchParamsLike, key: string): string[] {
  const values = params
    .getAll(key)
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter(Boolean);
  return [...new Set(values)];
}

function isOneOf<T extends string>(options: ReadonlyArray<T>, value: string): value is T {
  return (options as ReadonlyArray<string>).includes(value);
}

/** Lee los filtros de la URL ignorando valores desconocidos. */
export function parseFilters(params: SearchParamsLike): ClosetFilters {
  const pick = <K extends Exclude<FacetKey, "talla">>(key: K): FacetValue[K][] =>
    readList(params, key).filter((value): value is FacetValue[K] => isOneOf(FACET_OPTIONS[key], value));
  const orden = params.get("orden") ?? "";
  return {
    q: (params.get("q") ?? "").trim().slice(0, 80),
    orden: isOneOf(SORT_KEYS, orden) ? orden : "recomendados",
    categoria: pick("categoria"),
    tipo: pick("tipo"),
    color: pick("color"),
    formalidad: pick("formalidad"),
    temporada: pick("temporada"),
    talla: [...new Set(readList(params, "talla").map(normalizeSize).filter((size): size is string => size != null))].slice(0, 20),
    estilo: pick("estilo"),
    ocasion: pick("ocasion"),
    estado: pick("estado"),
  };
}

/** Orden de tallas: primero las de letra (XS → XXXXL), luego números de menor a mayor. */
export function compareSizes(a: string, b: string): number {
  const letterA = LETTER_SIZES.indexOf(a as (typeof LETTER_SIZES)[number]);
  const letterB = LETTER_SIZES.indexOf(b as (typeof LETTER_SIZES)[number]);
  if (letterA !== -1 || letterB !== -1) {
    if (letterA === -1) return 1;
    if (letterB === -1) return -1;
    return letterA - letterB;
  }
  const numberA = Number.parseFloat(a);
  const numberB = Number.parseFloat(b);
  if (Number.isFinite(numberA) && Number.isFinite(numberB) && numberA !== numberB) return numberA - numberB;
  return a.localeCompare(b, "es-MX", { numeric: true });
}

function sortedValues(key: FacetKey, values: ReadonlyArray<string>): string[] {
  if (key === "talla") return [...values].sort(compareSizes);
  const options = FACET_OPTIONS[key] as ReadonlyArray<string>;
  return [...values].sort((a, b) => options.indexOf(a) - options.indexOf(b));
}

/** Filtros → query string canónico, legible y sin valores por defecto ("" si no hay filtros). */
export function filtersToSearch(filters: ClosetFilters): string {
  const parts: string[] = [];
  if (filters.q) parts.push(`q=${encodeURIComponent(filters.q)}`);
  for (const key of FACET_KEYS) {
    const values = sortedValues(key, filters[key]);
    if (values.length) parts.push(`${key}=${values.map(encodeURIComponent).join(",")}`);
  }
  if (filters.orden !== "recomendados") parts.push(`orden=${filters.orden}`);
  return parts.join("&");
}

// ── Cambios ─────────────────────────────────────────────────────────────────

/** Marca o desmarca una opción (los valores vienen de facetOptions o de la URL ya validada). */
export function toggleFacet(filters: ClosetFilters, key: FacetKey, value: string): ClosetFilters {
  const current: ReadonlyArray<string> = filters[key];
  const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
  return { ...filters, [key]: sortedValues(key, next) };
}

export function clearFacet(filters: ClosetFilters, key: FacetKey | "q"): ClosetFilters {
  return { ...filters, [key]: key === "q" ? "" : [] };
}

/** Quita todos los filtros y la búsqueda; conserva el orden elegido. */
export function clearAllFilters(filters: ClosetFilters): ClosetFilters {
  return { ...EMPTY_FILTERS, orden: filters.orden };
}

export function activeFilterCount(filters: ClosetFilters): number {
  return FACET_KEYS.reduce((total, key) => total + filters[key].length, filters.q ? 1 : 0);
}

// ── Búsqueda de texto ───────────────────────────────────────────────────────

export function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/** Raíz simple para que "negra" encuentre "negro" y "camisas" encuentre "camisa". */
function stem(word: string): string {
  if (word.length <= 3) return word;
  return word.replace(/(es|s)$/, "").replace(/[aoe]$/, "");
}

const searchWords = new WeakMap<Garment, string[]>();

function wordsOf(garment: Garment): string[] {
  let words = searchWords.get(garment);
  if (!words) {
    const text = [
      garment.name,
      GARMENT_TYPE_NAMES[garment.type],
      GARMENT_TYPE_LABELS[garment.type],
      GARMENT_CATEGORY_LABELS[garment.category],
      FORMALITY_LABELS[garment.formality],
      PATTERN_LABELS[garment.pattern],
      garment.brand,
      garment.material,
      garment.size,
      garment.description,
      ...garment.colors.map((color) => color.name),
      ...garment.colorFamilies.map((color) => COLOR_FAMILY_INFO[color].label),
      ...garment.styles.map((style) => STYLE_LABELS[style]),
      ...garment.occasions.map((occasion) => OCCASION_LABELS[occasion]),
      ...garment.seasons.map((season) => SEASON_LABELS[season]),
    ]
      .filter(Boolean)
      .join(" ");
    words = normalizeText(text).split(/[^a-z0-9ñ]+/).filter(Boolean);
    searchWords.set(garment, words);
  }
  return words;
}

/** Todas las palabras buscadas deben aparecer (al inicio de alguna palabra o con la misma raíz). */
export function matchesQuery(garment: Garment, query: string): boolean {
  const tokens = normalizeText(query).split(/[^a-z0-9ñ]+/).filter(Boolean);
  if (!tokens.length) return true;
  const words = wordsOf(garment);
  return tokens.every((token) => {
    const tokenStem = stem(token);
    return words.some((word) => word.startsWith(token) || stem(word).startsWith(tokenStem));
  });
}

// ── Coincidencias y conteos ─────────────────────────────────────────────────

export function garmentStatuses(garment: Garment, today: string): StatusFilter[] {
  const statuses: StatusFilter[] = [];
  if (garment.favorite) statuses.push("favoritas");
  if (timesWorn(garment) === 0) statuses.push("nunca_usadas");
  if (isUnused(garment, today)) statuses.push("sin_usar");
  if (inLaundry(garment)) statuses.push("lavanderia");
  if (garment.archived) statuses.push("archivadas");
  return statuses;
}

function facetValuesOf(garment: Garment, key: FacetKey, today: string): ReadonlyArray<string> {
  switch (key) {
    case "categoria":
      return [garment.category];
    case "tipo":
      return [garment.type];
    case "color":
      return garment.colorFamilies;
    case "formalidad":
      return [garment.formality];
    case "temporada":
      return garment.seasons.length ? garment.seasons : ["todo_el_ano"];
    case "talla": {
      const size = garment.size ? normalizeSize(garment.size) : null;
      return size ? [size] : [];
    }
    case "estilo":
      return garment.styles;
    case "ocasion":
      return garment.occasions;
    case "estado":
      return garmentStatuses(garment, today);
  }
}

/** "Archivadas" cambia el alcance: con ella se ven solo las archivadas; sin ella, solo las activas. */
function showsArchived(filters: ClosetFilters): boolean {
  return filters.estado.includes("archivadas");
}

/** Dentro de un filtro basta con una opción (O); entre filtros deben cumplirse todos (Y). */
function matchesFacet(garment: Garment, key: FacetKey, filters: ClosetFilters, today: string): boolean {
  const selected: ReadonlyArray<string> =
    key === "estado" ? filters.estado.filter((status) => status !== "archivadas") : filters[key];
  if (!selected.length) return true;
  return facetValuesOf(garment, key, today).some((value) => selected.includes(value));
}

export function matchesFilters(garment: Garment, filters: ClosetFilters, today: string): boolean {
  if (garment.archived !== showsArchived(filters)) return false;
  if (!matchesQuery(garment, filters.q)) return false;
  return FACET_KEYS.every((key) => matchesFacet(garment, key, filters, today));
}

export type FacetCounts = Record<FacetKey, Map<string, number>>;

/**
 * Cuántas prendas habría con cada opción, respetando los demás filtros
 * (como el "(12)" junto a cada filtro de la tienda).
 */
export function facetCounts(garments: ReadonlyArray<Garment>, filters: ClosetFilters, today: string): FacetCounts {
  const counts = Object.fromEntries(FACET_KEYS.map((key) => [key, new Map<string, number>()])) as FacetCounts;
  const archivedScope = showsArchived(filters);
  for (const garment of garments) {
    if (!matchesQuery(garment, filters.q)) continue;
    const failing = FACET_KEYS.filter((key) => !matchesFacet(garment, key, filters, today));
    if (failing.length > 1) continue;
    for (const key of FACET_KEYS) {
      if (failing.length === 1 && failing[0] !== key) continue;
      for (const value of facetValuesOf(garment, key, today)) {
        // "Archivadas" cuenta todas las archivadas; lo demás, solo las del alcance actual.
        const inScope = key === "estado" && value === "archivadas" ? true : garment.archived === archivedScope;
        if (inScope) counts[key].set(value, (counts[key].get(value) ?? 0) + 1);
      }
    }
  }
  return counts;
}

export type FacetOption = { value: string; label: string; count: number; checked: boolean };

export function facetOptionLabel(key: FacetKey, value: string): string {
  switch (key) {
    case "categoria":
      return GARMENT_CATEGORY_LABELS[value as GarmentCategory] ?? value;
    case "tipo":
      return GARMENT_TYPE_LABELS[value as GarmentType] ?? value;
    case "color":
      return COLOR_FAMILY_INFO[value as ColorFamily]?.label ?? value;
    case "formalidad":
      return FORMALITY_LABELS[value as Formality] ?? value;
    case "temporada":
      return SEASON_FILTER_LABELS[value as SeasonFilter] ?? value;
    case "estilo":
      return STYLE_LABELS[value as Style] ?? value;
    case "ocasion":
      return OCCASION_LABELS[value as Occasion] ?? value;
    case "estado":
      return STATUS_FILTER_LABELS[value as StatusFilter] ?? value;
    case "talla":
      return value;
  }
}

/** Opciones que vale la pena mostrar: las que tienen prendas y las ya marcadas. */
export function facetOptions(key: FacetKey, counts: FacetCounts, filters: ClosetFilters): FacetOption[] {
  const selected = filters[key] as ReadonlyArray<string>;
  const values =
    key === "talla"
      ? [...new Set([...counts.talla.keys(), ...selected])].sort(compareSizes)
      : (FACET_OPTIONS[key] as ReadonlyArray<string>);
  return values
    .map((value) => ({
      value,
      label: facetOptionLabel(key, value),
      count: counts[key].get(value) ?? 0,
      checked: selected.includes(value),
    }))
    .filter((option) => option.count > 0 || option.checked);
}

export type ActiveChip = { key: FacetKey | "q"; value: string; label: string };

export function activeChips(filters: ClosetFilters): ActiveChip[] {
  const chips: ActiveChip[] = filters.q ? [{ key: "q", value: filters.q, label: `“${filters.q}”` }] : [];
  for (const key of FACET_KEYS) {
    for (const value of filters[key]) chips.push({ key, value, label: facetOptionLabel(key, value) });
  }
  return chips;
}

/** Título de la sección cuando hay un solo filtro principal (para el breadcrumb). */
export function scopeTitle(filters: ClosetFilters): string | null {
  if (filters.tipo.length === 1) return GARMENT_TYPE_LABELS[filters.tipo[0]];
  if (filters.categoria.length === 1) return GARMENT_CATEGORY_LABELS[filters.categoria[0]];
  if (filters.formalidad.length === 1) return FORMALITY_LABELS[filters.formalidad[0]];
  if (filters.estado.length === 1) return STATUS_FILTER_LABELS[filters.estado[0]];
  if (filters.q) return `Resultados de “${filters.q}”`;
  return null;
}

// ── Orden ───────────────────────────────────────────────────────────────────

/** Las que aún no tienen fecha (se están guardando) cuentan como las más nuevas. */
function createdTime(garment: Garment): number {
  return garment.createdAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
}

function compareDays(a: string | null, b: string | null): number {
  return (a ?? "").localeCompare(b ?? "");
}

function costRank(garment: Garment): number {
  return garment.priceMXN == null ? -1 : garment.priceMXN / Math.max(timesWorn(garment), 1);
}

export function sortGarments(garments: ReadonlyArray<Garment>, orden: SortKey): Garment[] {
  const newestFirst = (a: Garment, b: Garment) => createdTime(b) - createdTime(a);
  const list = [...garments];
  switch (orden) {
    case "recientes":
      return list.sort(newestFirst);
    case "mas_usadas":
      return list.sort(
        (a, b) => timesWorn(b) - timesWorn(a) || compareDays(lastWornDate(b), lastWornDate(a)) || newestFirst(a, b),
      );
    case "menos_usadas":
      return list.sort(
        (a, b) => timesWorn(a) - timesWorn(b) || compareDays(lastWornDate(a), lastWornDate(b)) || createdTime(a) - createdTime(b),
      );
    case "costo_por_uso":
      return list.sort((a, b) => costRank(b) - costRank(a) || newestFirst(a, b));
    case "recomendados":
      return list.sort((a, b) => Number(b.favorite) - Number(a.favorite) || newestFirst(a, b));
  }
}

export function applyFilters(garments: ReadonlyArray<Garment>, filters: ClosetFilters, today: string): Garment[] {
  return sortGarments(
    garments.filter((garment) => matchesFilters(garment, filters, today)),
    filters.orden,
  );
}
