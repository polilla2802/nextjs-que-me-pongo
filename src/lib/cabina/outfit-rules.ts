import { daysBetween } from "@/lib/dates";
import type { AiCatalogItem, AiWeather, OutfitsRequest } from "@/lib/schemas/api";
import {
  COLOR_FAMILY_INFO,
  FORMALITIES,
  OCCASION_LABELS,
  type ColorFamily,
  type Formality,
  type GarmentCategory,
  type GarmentType,
  type Occasion,
} from "@/lib/schemas/enums";
import type { Pattern } from "@/lib/schemas/garment";
import { conditionScoreOf, isFlawed, isWornOut } from "@/lib/schemas/condition";
import { outfitGarmentIds, type OutfitItems } from "@/lib/schemas/outfit";
import { rainChanceOf } from "@/lib/weather";

/**
 * Capa 1 de La Cabina: reglas de moda en código. Corren en el servidor y en el navegador (sin IA, sin costo).
 * - `prefilterCatalog` quita lo que no puede ir antes de llamar a Sonnet (menos tokens, menos errores).
 * - `scoreOutfit` revisa cada outfit que propone Sonnet: descarta los que rompen una regla dura
 *   y da un puntaje de 0 a 1 para quedarse con los mejores. Con el mismo puntaje se califican
 *   los outfits armados a mano ("Analizar mi outfit").
 *
 * La meta: que la persona se vea lo mejor posible PARA LA OCASIÓN con la ropa que ya tiene. Por eso el 10 cuesta:
 * no basta con no equivocarse (colores neutros, formalidad correcta), también cuentan la ocasión, el estado de la
 * ropa, un punto de interés, la proporción y el calzado.
 */

/** Lo que las reglas necesitan de cada prenda: su ficha de texto y su categoría. */
export type RuleEntry = { item: AiCatalogItem; category: GarmentCategory };

/** Para qué se arma el outfit y lo que importa del perfil. */
export type RuleRequest = Pick<OutfitsRequest, "formality" | "season" | "today"> & {
  occasion?: Occasion | null;
  /** El clima del día: no cambia la calificación, pero La Cabina lo usa para elegir (ver `score`). */
  weather?: AiWeather | null;
  /**
   * La Cabina lo prende cuando el clóset (ya filtrado) tiene calzado que va: entonces un outfit sin calzado
   * rompe una regla dura. Al calificar un outfit hecho a mano no se usa (puede que no haya registrado sus zapatos).
   */
  requireShoes?: boolean;
  profile: Pick<OutfitsRequest["profile"], "favoriteColors" | "avoidColors"> &
    Partial<Pick<OutfitsRequest["profile"], "undertone" | "fitPreference">>;
};

/** formal = 0 … casual = 3. Vecinos (diferencia 1) se pueden mezclar; opuestos no. */
export const FORMALITY_RANK: Readonly<Record<Formality, number>> = Object.fromEntries(
  FORMALITIES.map((formality, index) => [formality, index]),
) as Record<Formality, number>;

/** Colores que funcionan como base y combinan con casi todo. */
const NEUTRALS: ReadonlySet<ColorFamily> = new Set(["negro", "blanco", "gris", "caqui", "beige", "marron", "azul_marino"]);

/** Estampados que no compiten entre sí (la mezclilla y las texturas se leen como lisos). */
const QUIET_PATTERNS = new Set(["liso", "mezclilla", "texturizado"]);

/** ¿El estampado no compite con otros? (liso, mezclilla, texturizado). */
export function isQuietPattern(pattern: string): boolean {
  return QUIET_PATTERNS.has(pattern);
}

/** Reglas duras: La Cabina descarta el outfit que rompe cualquiera. */
export const HARD_RULES = {
  opposite: "mezcla formalidades opuestas",
  formality: "no corresponde a la formalidad pedida",
  prints: "más de un estampado protagonista",
  coat: "abrigo en verano",
  occasion: "lleva una prenda que no va con la ocasión",
  shoes: "le falta el calzado",
} as const;

// ── Ocasión ─────────────────────────────────────────────────────────────────

export type OccasionRule = {
  /** Tipos que no van nunca (regla dura; el prefiltro ni siquiera se los manda a Sonnet). */
  banned: GarmentType[];
  /** Tipos o estampados que se pueden, pero restan (no lucen para la ocasión). */
  discouraged: GarmentType[];
  discouragedPatterns: Pattern[];
  /** Ocasión arreglada: una prenda vieja se nota mucho. */
  dressy: boolean;
  /** Pide un punto de interés (un color, un estampado): un outfit plano se queda corto. */
  wantsFocal: boolean;
  /** Para los prompts. */
  summary: string;
};

/** Qué pide cada ocasión. Solo prohíbe lo que de verdad no va; lo dudoso resta en lugar de descartar. */
export const OCCASION_RULES: Readonly<Record<Occasion, OccasionRule>> = {
  cita: {
    banned: ["pants"],
    discouraged: ["sudadera", "gorra", "rompevientos"],
    discouragedPatterns: [],
    dressy: true,
    wantsFocal: false,
    summary: "cuidado pero relajado; nada de pants, y mejor sin sudaderas ni gorras",
  },
  trabajo: {
    banned: ["shorts", "sandalias", "gorra", "pants"],
    discouraged: ["sudadera", "rompevientos", "gorro"],
    discouragedPatterns: ["grafico"],
    dressy: true,
    wantsFocal: false,
    summary: "pulcro; nada de shorts, sandalias, gorra ni pants, y mejor sin sudaderas ni gráficos",
  },
  cena: {
    banned: ["pants"],
    discouraged: ["sudadera", "gorra", "shorts", "rompevientos"],
    discouragedPatterns: [],
    dressy: true,
    wantsFocal: false,
    summary: "arreglado; nada de pants, y mejor sin sudaderas, gorras ni shorts",
  },
  fiesta: {
    banned: ["pants"],
    discouraged: ["sudadera", "rompevientos"],
    discouragedPatterns: [],
    dressy: true,
    wantsFocal: true,
    summary: "con una prenda llamativa, de color o con estampado; nada de pants",
  },
  viaje: {
    banned: [],
    discouraged: [],
    discouragedPatterns: [],
    dressy: false,
    wantsFocal: false,
    summary: "cómodo y práctico",
  },
  deporte: {
    banned: ["jeans", "pantalon", "falda", "vestido", "camisa", "saco", "abrigo", "zapatos", "mocasines", "botas", "sandalias"],
    discouraged: [],
    discouragedPatterns: [],
    dressy: false,
    wantsFocal: false,
    summary: "ropa deportiva y tenis; nada de jeans, camisas, sacos ni zapatos",
  },
  diario: {
    banned: [],
    discouraged: [],
    discouragedPatterns: [],
    dressy: false,
    wantsFocal: false,
    summary: "cómodo y con estilo",
  },
};

/** Las reglas por ocasión en texto, para los prompts. */
export function describeOccasionRules(): string {
  return (Object.keys(OCCASION_RULES) as Occasion[])
    .map((occasion) => `${OCCASION_LABELS[occasion].toLowerCase()} (${OCCASION_RULES[occasion].summary})`)
    .join("; ");
}

/** ¿La prenda está prohibida para la ocasión? */
export function bannedForOccasion(item: Pick<AiCatalogItem, "type">, occasion: Occasion | null | undefined): boolean {
  return occasion != null && OCCASION_RULES[occasion].banned.includes(item.type);
}

// ── Color ───────────────────────────────────────────────────────────────────

function rgbOf(family: ColorFamily): [number, number, number] {
  const hex = COLOR_FAMILY_INFO[family].hex.slice(1);
  return [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255) as [number, number, number];
}

function hueOf(family: ColorFamily): number {
  const [r, g, b] = rgbOf(family);
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  if (delta === 0) return 0;
  const hue = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return (hue * 60 + 360) % 360;
}

/** Qué tan claro se ve un color (0 = negro, 1 = blanco). */
export function lightnessOf(family: ColorFamily): number {
  if (family === "multicolor") return 0.5;
  const [r, g, b] = rgbOf(family);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** El color protagonista de la prenda: su primera familia que no sea neutra (o null si es neutra). */
export function accentColor(entry: RuleEntry): ColorFamily | null {
  if (entry.item.pattern === "mezclilla") return null;
  return entry.item.colorFamilies.find((family) => !NEUTRALS.has(family)) ?? null;
}

/** Cómo se llevan los colores protagonistas del outfit. */
export type ColorRelation =
  | "neutros"
  | "un_color"
  | "analogos"
  | "complementarios"
  | "triada"
  | "choque"
  | "tres_colores"
  | "demasiados"
  | "multicolor";

export type ColorAnalysis = { harmony: number; accents: ColorFamily[]; relation: ColorRelation };

/** Dos colores protagonistas según su distancia en el círculo cromático. */
export function pairHarmony(a: ColorFamily, b: ColorFamily): { value: number; relation: ColorRelation } {
  const d = hueDistance(hueOf(a), hueOf(b));
  if (d <= 35) return { value: 0.9, relation: "analogos" };
  if (Math.abs(d - 180) <= 25) return { value: 0.85, relation: "complementarios" };
  if (Math.abs(d - 120) <= 20) return { value: 0.65, relation: "triada" };
  return { value: 0.2, relation: "choque" };
}

/** Armonía de color (1 = clara, 0.1 = demasiados colores), qué colores protagonizan y cómo se llevan. */
export function analyzeColors(entries: ReadonlyArray<RuleEntry>): ColorAnalysis {
  const accents = [...new Set(entries.map(accentColor).filter((family): family is ColorFamily => family != null))];
  if (accents.includes("multicolor")) return { harmony: accents.length === 1 ? 0.9 : 0.3, accents, relation: "multicolor" };
  if (accents.length === 0) return { harmony: 1, accents, relation: "neutros" };
  if (accents.length === 1) return { harmony: 1, accents, relation: "un_color" };
  if (accents.length > 3) return { harmony: 0.1, accents, relation: "demasiados" };
  let total = 0;
  let pairs = 0;
  let relation: ColorRelation = "tres_colores";
  for (let i = 0; i < accents.length; i += 1) {
    for (let j = i + 1; j < accents.length; j += 1) {
      const pair = pairHarmony(accents[i], accents[j]);
      total += pair.value;
      pairs += 1;
      if (accents.length === 2) relation = pair.relation;
    }
  }
  return { harmony: (total / pairs) * (accents.length === 3 ? 0.8 : 1), accents, relation };
}

/** 1 = armonía clara, 0.1 = demasiados colores. */
export function colorHarmony(entries: ReadonlyArray<RuleEntry>): number {
  return analyzeColors(entries).harmony;
}

/** Colores que favorecen cerca de la cara según el subtono (el neutro va con todo, así que no suma). */
const UNDERTONE_COLORS: Readonly<Record<"frio" | "calido", ReadonlySet<ColorFamily>>> = {
  calido: new Set(["naranja", "amarillo", "caqui", "beige", "marron", "verde", "rojo"]),
  frio: new Set(["azul", "azul_marino", "morado", "rosa", "vino", "gris"]),
};

// ── Prefiltro ───────────────────────────────────────────────────────────────

/**
 * Quita prendas fuera de temporada, de una formalidad opuesta o prohibidas para la ocasión.
 * Las prendas con candado siempre se quedan.
 */
export function prefilterCatalog<T extends RuleEntry>(
  entries: ReadonlyArray<T>,
  request: Pick<RuleRequest, "formality" | "season" | "occasion">,
  lockedIds: ReadonlySet<string>,
): T[] {
  const wanted = FORMALITY_RANK[request.formality];
  return entries.filter(({ item, category }) => {
    if (lockedIds.has(item.id)) return true;
    if (request.season && item.seasons.length > 0 && !item.seasons.includes(request.season)) return false;
    // Los accesorios no se filtran por formalidad ni por ocasión. El resto, calzado incluido, debe quedar a 1 nivel
    // de lo pedido: en scoreOutfit cualquier prenda más lejos rompe una regla dura, así que mandarla a Sonnet solo
    // gastaría tokens.
    if (category === "accessory") return true;
    if (bannedForOccasion(item, request.occasion)) return false;
    return Math.abs(FORMALITY_RANK[item.formality] - wanted) <= 1;
  });
}

// ── Puntaje ─────────────────────────────────────────────────────────────────

/**
 * Cuánto vale cada parte del puntaje (suman 1). Si una parte no aplica (sin ocasión, o sin saber el corte de las
 * prendas), las demás se reparten su peso.
 */
export const SCORE_WEIGHTS = {
  colors: 0.33,
  formality: 0.2,
  occasion: 0.15,
  shoes: 0.12,
  interest: 0.08,
  condition: 0.07,
  proportion: 0.05,
} as const;
export type ScorePartKey = keyof typeof SCORE_WEIGHTS;
export const SCORE_PART_KEYS = Object.keys(SCORE_WEIGHTS) as ScorePartKey[];

/** Ajustes fuera de las partes (sobre 1). */
export const SCORE_ADJUSTMENTS = {
  /** Por prenda en un color favorito (máximo 2 prendas). */
  favorite: 0.05,
  /** Por prenda en un color que evita. */
  avoided: 0.15,
  /** Por prenda gastada (4/10 o menos, o "vieja") en una ocasión arreglada o un look formal: se nota mucho. */
  wornOut: 0.2,
  /** Por prenda con detalles (5 o 6/10) en una ocasión arreglada o un look formal. */
  flawed: 0.08,
  /** Por prenda que no luce para la ocasión (una sudadera en una cita). */
  discouraged: 0.1,
  /** Una vez, si lo que va cerca de la cara favorece su subtono. */
  undertone: 0.03,
  /** Solo para elegir en La Cabina, por prenda usada hace menos de 3 días: desempata, no le gana al estilo. */
  recent: 0.02,
  /** Solo para elegir en La Cabina, por cada cosa que no va con el clima del día. */
  weather: 0.06,
} as const;

/** Qué tanto llama la atención el outfit. */
export type InterestKind = "color" | "estampado" | "contraste" | "tonal_elegante" | "plano" | "sin_detalle";
/** Cómo se equilibran los cortes de arriba y abajo. */
export type ProportionKind = "equilibrada" | "todo_holgado" | "todo_ajustado";
export type WeatherIssueKind = "lluvia" | "calor" | "frio" | "sin_capa";

/** De dónde sale el puntaje, para explicarlo en pantalla. */
export type ScoreBreakdown = {
  /** Valor de cada parte (0 a 1) o null si no aplica. */
  parts: Record<ScorePartKey, number | null>;
  /** Cuántos puntos (sobre 10) vale cada parte en este outfit, ya repartidas las que no aplican. */
  maxPoints: Record<ScorePartKey, number>;
  colors: ColorAnalysis;
  /** 0 a 1. */
  formalityFit: number;
  /** Formalidad promedio de la ropa (0 = formal … 3 = casual). */
  averageFormality: number;
  hasShoes: boolean;
  /** Prendas con estampado protagonista. */
  printedIds: string[];
  occasion: Occasion | null;
  /** Prendas etiquetadas para la ocasión, sin etiquetas de ocasión, para otras ocasiones y que no lucen para esta. */
  occasionIds: { match: string[]; untagged: string[]; other: string[]; discouraged: string[]; banned: string[] };
  interest: { kind: InterestKind; contrast: number };
  /** Prendas gastadas (4/10 o menos, o "vieja") y si la ocasión o la formalidad es arreglada (entonces restan aparte). */
  wornOutIds: string[];
  /** Prendas con detalles (5 o 6/10): en algo arreglado restan un poco. */
  flawedIds: string[];
  dressy: boolean;
  proportion: ProportionKind | null;
  /** Prendas con un color que la persona evita o con uno de sus favoritos. */
  avoidedIds: string[];
  favoriteIds: string[];
  /** Prendas cerca de la cara en un color que favorece su subtono (frío o cálido; el neutro no suma). */
  flatteringIds: string[];
  undertone: "frio" | "calido" | null;
  /** Prendas usadas hace menos de 3 días (solo cuentan en `score`: La Cabina prefiere rotar). */
  recentIds: string[];
  /** Lo que no va con el clima del día (solo cuenta en `score`). */
  weatherIssues: Array<{ kind: WeatherIssueKind; id: string | null }>;
};

export type RuleCheck = {
  ok: boolean;
  /** Para elegir opciones en La Cabina: incluye la rotación y el clima (0 a 1). */
  score: number;
  /** El outfit en sí, sin la rotación ni el clima (0 a 1): es la calificación que se muestra. */
  styleScore: number;
  broken: string[];
  breakdown: ScoreBreakdown;
};

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

/**
 * Estado de una prenda (0 a 1) según su calificación del 1 al 10 (la manual o la del estado general; el índice es la
 * calificación). Coincide con lo de antes para cada estado general: nueva (10) 1, usada (8) 0.9 y vieja (4) 0.5.
 * En algo arreglado, además, cada prenda gastada o con detalles resta aparte (`SCORE_ADJUSTMENTS`).
 */
const CONDITION_VALUES = [0, 0.1, 0.2, 0.35, 0.5, 0.65, 0.75, 0.85, 0.9, 0.95, 1] as const;
/** Sin estado registrado se toma como una prenda en buen estado promedio. */
const NO_CONDITION_VALUE = 0.85;

function conditionValue(item: AiCatalogItem): number {
  const score = conditionScoreOf(item);
  return score == null ? NO_CONDITION_VALUE : CONDITION_VALUES[score];
}

function occasionPart(clothes: ReadonlyArray<RuleEntry>, occasion: Occasion | null): { value: number | null; ids: ScoreBreakdown["occasionIds"] } {
  const ids: ScoreBreakdown["occasionIds"] = { match: [], untagged: [], other: [], discouraged: [], banned: [] };
  if (!occasion || !clothes.length) return { value: null, ids };
  const rule = OCCASION_RULES[occasion];
  let total = 0;
  for (const { item } of clothes) {
    if (rule.banned.includes(item.type)) {
      ids.banned.push(item.id);
    } else if (rule.discouraged.includes(item.type) || rule.discouragedPatterns.includes(item.pattern)) {
      ids.discouraged.push(item.id);
    } else if (item.occasions.includes(occasion)) {
      ids.match.push(item.id);
      total += 1;
    } else if (item.occasions.length === 0) {
      ids.untagged.push(item.id);
      total += 0.7;
    } else {
      ids.other.push(item.id);
      total += 0.5;
    }
  }
  return { value: total / clothes.length, ids };
}

function interestPart(
  items: OutfitItems,
  byId: ReadonlyMap<string, RuleEntry>,
  colors: ColorAnalysis,
  printedCount: number,
  context: { formal: boolean; wantsFocal: boolean },
): { value: number; kind: InterestKind; contrast: number } {
  const main = [items.top, items.bottom, items.onepiece, items.outerwear];
  if (main.filter(Boolean).length < 2) main.push(items.footwear);
  const light = main
    .map((id) => (id ? byId.get(id) : undefined))
    .filter((entry): entry is RuleEntry => entry != null && entry.item.colorFamilies.length > 0)
    .map((entry) => lightnessOf(entry.item.colorFamilies[0]));
  const contrast = light.length >= 2 ? Math.max(...light) - Math.min(...light) : 0;
  const singleAccent = ["un_color", "analogos", "complementarios"].includes(colors.relation) || (colors.relation === "multicolor" && colors.accents.length === 1);
  if (singleAccent) return { value: 1, kind: "color", contrast };
  if (printedCount === 1) return { value: 1, kind: "estampado", contrast };
  if (context.wantsFocal) return { value: 0.5, kind: "sin_detalle", contrast };
  if (contrast >= 0.35) return { value: 0.9, kind: "contraste", contrast };
  if (context.formal) return { value: 0.85, kind: "tonal_elegante", contrast };
  return { value: 0.6, kind: "plano", contrast };
}

function proportionPart(
  items: OutfitItems,
  byId: ReadonlyMap<string, RuleEntry>,
  preference: RuleRequest["profile"]["fitPreference"],
): { value: number | null; kind: ProportionKind | null } {
  const top = items.top ? byId.get(items.top)?.item.fit : null;
  const bottom = items.bottom ? byId.get(items.bottom)?.item.fit : null;
  if (!top || !bottom) return { value: null, kind: null };
  if (top === "holgado" && bottom === "holgado") return { value: preference === "holgado" ? 0.8 : 0.45, kind: "todo_holgado" };
  if (top === "ajustado" && bottom === "ajustado") return { value: preference === "ajustado" ? 0.9 : 0.7, kind: "todo_ajustado" };
  return { value: 1, kind: "equilibrada" };
}

const RAIN_MATERIALS = /gamuza|ante\b|nobuck/i;
const HEAVY_TYPES: ReadonlySet<GarmentType> = new Set(["abrigo", "sueter", "gorro"]);
const WARM_TOPS: ReadonlySet<GarmentType> = new Set(["sueter", "sudadera"]);

function weatherIssues(clothes: ReadonlyArray<RuleEntry>, weather: AiWeather | null | undefined): ScoreBreakdown["weatherIssues"] {
  if (!weather) return [];
  const issues: ScoreBreakdown["weatherIssues"] = [];
  const rainy = rainChanceOf(weather) >= 60 || weather.rainMm >= 2;
  const hot = weather.feelsMaxC >= 30;
  const cold = weather.feelsMinC <= 10;
  for (const { item } of clothes) {
    if (rainy && (item.type === "sandalias" || (item.material != null && RAIN_MATERIALS.test(item.material)))) {
      issues.push({ kind: "lluvia", id: item.id });
    } else if (hot && HEAVY_TYPES.has(item.type)) {
      issues.push({ kind: "calor", id: item.id });
    } else if (cold && (item.type === "shorts" || item.type === "sandalias")) {
      issues.push({ kind: "frio", id: item.id });
    }
  }
  if (cold && !clothes.some((entry) => entry.category === "outerwear" || WARM_TOPS.has(entry.item.type))) {
    issues.push({ kind: "sin_capa", id: null });
  }
  return issues;
}

/** Revisa un outfit ya armado (después de `sanitizeOutfits`, o uno hecho a mano). */
export function scoreOutfit(items: OutfitItems, byId: ReadonlyMap<string, RuleEntry>, request: RuleRequest): RuleCheck {
  const entries = outfitGarmentIds(items)
    .map((id) => byId.get(id))
    .filter((entry): entry is RuleEntry => entry != null);
  const clothes = entries.filter((entry) => entry.category !== "accessory");
  const occasion = request.occasion ?? null;
  const occasionRule = occasion ? OCCASION_RULES[occasion] : null;
  const broken: string[] = [];

  // Reglas duras
  const wanted = FORMALITY_RANK[request.formality];
  const ranks = clothes.map((entry) => FORMALITY_RANK[entry.item.formality]);
  if (ranks.length && Math.max(...ranks) - Math.min(...ranks) > 1) broken.push(HARD_RULES.opposite);
  const average = ranks.length ? ranks.reduce((sum, rank) => sum + rank, 0) / ranks.length : wanted;
  if (Math.abs(average - wanted) > 1) broken.push(HARD_RULES.formality);
  const printed = clothes.filter((entry) => !QUIET_PATTERNS.has(entry.item.pattern));
  if (printed.length > 1) broken.push(HARD_RULES.prints);
  if (request.season === "verano" && items.outerwear && byId.get(items.outerwear)?.item.type === "abrigo") {
    broken.push(HARD_RULES.coat);
  }
  const occasionScore = occasionPart(clothes, occasion);
  if (occasionScore.ids.banned.length) broken.push(HARD_RULES.occasion);
  const hasShoes = Boolean(items.footwear && byId.has(items.footwear));
  if (request.requireShoes && !hasShoes) broken.push(HARD_RULES.shoes);

  // Partes del puntaje
  const colors = analyzeColors(clothes);
  const formalityFit = 1 - Math.min(1, Math.abs(average - wanted));
  const formal = wanted <= FORMALITY_RANK.semi_formal || occasion === "trabajo";
  const dressy = wanted <= FORMALITY_RANK.semi_formal || occasionRule?.dressy === true;
  const interest = interestPart(items, byId, colors, printed.length, { formal, wantsFocal: occasionRule?.wantsFocal === true });
  const conditionValues = clothes.map((entry) => conditionValue(entry.item));
  const proportion = proportionPart(items, byId, request.profile.fitPreference);
  const parts: Record<ScorePartKey, number | null> = {
    colors: colors.harmony,
    formality: formalityFit,
    occasion: occasionScore.value,
    shoes: hasShoes ? 1 : 0,
    interest: interest.value,
    condition: conditionValues.length ? Math.min(...conditionValues) : null,
    proportion: proportion.value,
  };
  const activeWeight = SCORE_PART_KEYS.reduce((sum, key) => sum + (parts[key] == null ? 0 : SCORE_WEIGHTS[key]), 0);
  const maxPoints = Object.fromEntries(
    SCORE_PART_KEYS.map((key) => [key, parts[key] == null ? 0 : (10 * SCORE_WEIGHTS[key]) / activeWeight]),
  ) as Record<ScorePartKey, number>;
  const base = SCORE_PART_KEYS.reduce((sum, key) => sum + (maxPoints[key] / 10) * (parts[key] ?? 0), 0);

  // Ajustes
  const avoided = new Set(request.profile.avoidColors);
  const favorite = new Set(request.profile.favoriteColors);
  const avoidedIds: string[] = [];
  const favoriteIds: string[] = [];
  for (const entry of clothes) {
    const families = entry.item.colorFamilies;
    if (families.some((family) => avoided.has(family))) avoidedIds.push(entry.item.id);
    else if (families.some((family) => favorite.has(family))) favoriteIds.push(entry.item.id);
  }
  const undertone = request.profile.undertone === "frio" || request.profile.undertone === "calido" ? request.profile.undertone : null;
  const flattering = undertone ? UNDERTONE_COLORS[undertone] : null;
  const flatteringIds = flattering
    ? [items.top, items.onepiece, items.outerwear]
        .map((id) => (id ? byId.get(id) : undefined))
        .filter((entry): entry is RuleEntry => entry != null && entry.item.colorFamilies[0] != null && flattering.has(entry.item.colorFamilies[0]))
        .map((entry) => entry.item.id)
    : [];
  const wornOutIds = clothes.filter((entry) => isWornOut(entry.item)).map((entry) => entry.item.id);
  const flawedIds = clothes.filter((entry) => isFlawed(entry.item)).map((entry) => entry.item.id);
  const adjustments =
    SCORE_ADJUSTMENTS.favorite * Math.min(2, favoriteIds.length) -
    SCORE_ADJUSTMENTS.avoided * avoidedIds.length -
    (dressy ? SCORE_ADJUSTMENTS.wornOut * wornOutIds.length + SCORE_ADJUSTMENTS.flawed * flawedIds.length : 0) -
    SCORE_ADJUSTMENTS.discouraged * occasionScore.ids.discouraged.length +
    (flatteringIds.length ? SCORE_ADJUSTMENTS.undertone : 0);

  const recentIds = clothes
    .filter((entry) => entry.item.lastWorn != null && daysBetween(entry.item.lastWorn, request.today) < 3)
    .map((entry) => entry.item.id);
  const issues = weatherIssues(clothes, request.weather);

  const style = clamp01(base + adjustments);
  return {
    ok: broken.length === 0,
    score: clamp01(style - SCORE_ADJUSTMENTS.recent * recentIds.length - SCORE_ADJUSTMENTS.weather * issues.length),
    styleScore: style,
    broken,
    breakdown: {
      parts,
      maxPoints,
      colors,
      formalityFit,
      averageFormality: average,
      hasShoes,
      printedIds: printed.map((entry) => entry.item.id),
      occasion,
      occasionIds: occasionScore.ids,
      interest: { kind: interest.kind, contrast: interest.contrast },
      wornOutIds,
      flawedIds,
      dressy,
      proportion: proportion.kind,
      avoidedIds,
      favoriteIds,
      flatteringIds,
      undertone,
      recentIds,
      weatherIssues: issues,
    },
  };
}
