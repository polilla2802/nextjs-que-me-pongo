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
 * La meta: que la persona se vea lo mejor posible PARA LA OCASIÓN con la ropa que ya tiene. La calificación mide qué
 * tan bien se ve el outfit, no qué tan formal es: un casual bien combinado puede sacar 10. Por eso el 10 cuesta:
 * no basta con no equivocarse (colores neutros, prendas del mismo nivel), también cuentan la ocasión, un punto de
 * interés, tus colores, el estado de la ropa, la proporción y el calzado. La formalidad pedida es una regla dura y,
 * al elegir entre opciones, La Cabina prefiere las que van justo a ese nivel.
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

/**
 * Prendas chicas: un estampado en la gorra o en el calzado se ve como detalle, no compite como el de una prenda
 * principal (arriba, abajo, una pieza o capa). Junto a otro estampado resta un poco, pero no rompe la regla.
 */
const SMALL_CATEGORIES: ReadonlySet<GarmentCategory> = new Set(["headwear", "footwear"]);

/** Lo que va cerca de la cara: ahí se nota si el color favorece el subtono. */
export const FACE_CATEGORIES: ReadonlySet<GarmentCategory> = new Set(["top", "onepiece", "outerwear", "headwear"]);

/** Reglas duras: La Cabina descarta el outfit que rompe cualquiera. */
export const HARD_RULES = {
  opposite: "mezcla formalidades opuestas",
  formality: "no corresponde a la formalidad pedida",
  prints: "más de una prenda principal estampada",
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
    banned: ["jeans", "pantalon", "falda", "vestido", "camisa", "guayabera", "saco", "abrigo", "zapatos", "mocasines", "botas", "sandalias"],
    discouraged: [],
    discouragedPatterns: [],
    dressy: false,
    wantsFocal: false,
    summary: "ropa deportiva y tenis; nada de jeans, camisas, guayaberas, sacos ni zapatos",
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

/** Qué tan claro se ve un color (0 = negro, 1 = blanco). */
export function lightnessOf(family: ColorFamily): number {
  if (family === "multicolor") return 0.5;
  const [r, g, b] = rgbOf(family);
  return 0.299 * r + 0.587 * g + 0.114 * b;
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
  | "tono_sobre_tono"
  | "analogos"
  | "complementarios"
  | "triada"
  | "choque"
  | "tres_colores"
  | "demasiados"
  | "multicolor";

export type ColorAnalysis = { harmony: number; accents: ColorFamily[]; relation: ColorRelation };

/**
 * Dónde cae cada color protagonista en el círculo cromático de los pintores (rojo, amarillo y azul), el que se usa en
 * moda, en pasos de 30°: los primarios y los secundarios quedan a 60° uno del otro. Vino y rosa son tonos del rojo
 * (oscuro y claro). No se usa el círculo de la pantalla (RGB): ahí el amarillo y el morado no son complementarios,
 * ni el azul y el morado vecinos. Los neutros no están porque no compiten.
 */
export const COLOR_WHEEL_STEP: Readonly<Partial<Record<ColorFamily, number>>> = {
  rojo: 0,
  vino: 0,
  rosa: 0,
  naranja: 2,
  amarillo: 4,
  verde: 6,
  azul: 8,
  morado: 10,
};

/** Dos colores protagonistas según cuántos pasos de 30° los separan en el círculo (de 0 a 6). */
const PAIR_BY_STEPS: ReadonlyArray<{ value: number; relation: ColorRelation }> = [
  // El mismo color en otro tono (rojo, vino y rosa): tono sobre tono.
  { value: 0.9, relation: "tono_sobre_tono" },
  // Vecinos: rojo y naranja, amarillo y verde, azul y morado…
  { value: 0.9, relation: "analogos" },
  { value: 0.9, relation: "analogos" },
  // A 90°: ni vecinos ni opuestos (con los colores de la app no pasa, pero queda definido).
  { value: 0.2, relation: "choque" },
  // A 120°: tríada (rojo, amarillo y azul; naranja, verde y morado). Se vale, pero es arriesgado.
  { value: 0.65, relation: "triada" },
  // Opuestos o casi: rojo y verde, amarillo y morado, azul y naranja. Contrastan bien.
  { value: 0.85, relation: "complementarios" },
  { value: 0.85, relation: "complementarios" },
];

/** Dos colores protagonistas según su distancia en el círculo cromático de los pintores. */
export function pairHarmony(a: ColorFamily, b: ColorFamily): { value: number; relation: ColorRelation } {
  const stepA = COLOR_WHEEL_STEP[a];
  const stepB = COLOR_WHEEL_STEP[b];
  // Un neutro (o multicolor) no es protagonista en el círculo: no compite con nada.
  if (stepA == null || stepB == null) return { value: 1, relation: "un_color" };
  const distance = Math.abs(stepA - stepB) % 12;
  return PAIR_BY_STEPS[Math.min(distance, 12 - distance)];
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
export const UNDERTONE_COLORS: Readonly<Record<"frio" | "calido", ReadonlySet<ColorFamily>>> = {
  calido: new Set(["naranja", "amarillo", "caqui", "beige", "marron", "verde", "rojo"]),
  frio: new Set(["azul", "azul_marino", "morado", "rosa", "vino", "gris"]),
};

/** El subtono que cuenta para los colores (frío o cálido); el neutro y el que no se sabe no cuentan. */
export function undertoneOf(undertone: string | null | undefined): "frio" | "calido" | null {
  return undertone === "frio" || undertone === "calido" ? undertone : null;
}

/**
 * ¿Un color, cerca de la cara, favorece el subtono? true si es de los suyos, false si es de los del subtono contrario
 * y null si no cuenta: negro, blanco, mezclilla y multicolor van con los dos (o no se sabe el subtono).
 */
export function undertoneSignal(family: ColorFamily | undefined, undertone: "frio" | "calido" | null): boolean | null {
  if (!undertone || !family) return null;
  if (UNDERTONE_COLORS[undertone].has(family)) return true;
  return UNDERTONE_COLORS[undertone === "frio" ? "calido" : "frio"].has(family) ? false : null;
}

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
 * Cuánto vale cada parte del puntaje (suman 1). Si una parte no aplica (sin ocasión, sin saber el corte de las
 * prendas o sin colores favoritos ni subtono en el perfil), las demás se reparten su peso.
 */
export const SCORE_WEIGHTS = {
  colors: 0.28,
  formality: 0.1,
  occasion: 0.15,
  shoes: 0.1,
  interest: 0.17,
  palette: 0.08,
  condition: 0.07,
  proportion: 0.05,
} as const;
export type ScorePartKey = keyof typeof SCORE_WEIGHTS;
export const SCORE_PART_KEYS = Object.keys(SCORE_WEIGHTS) as ScorePartKey[];

/** Ajustes fuera de las partes (sobre 1). */
export const SCORE_ADJUSTMENTS = {
  /** Por prenda en un color que evita. */
  avoided: 0.15,
  /** Por prenda gastada (4/10 o menos, o "vieja") en una ocasión arreglada o un look formal: se nota mucho. */
  wornOut: 0.2,
  /** Por prenda con detalles (5 o 6/10) en una ocasión arreglada o un look formal. */
  flawed: 0.08,
  /** Por prenda que no luce para la ocasión (una sudadera en una cita). */
  discouraged: 0.1,
  /** Por gorra o calzado estampado que se suma a otro estampado: compite un poco (no rompe la regla). */
  busyPrint: 0.05,
  /**
   * Solo para elegir en La Cabina, por cada nivel que el promedio de la ropa se aleja de la formalidad pedida:
   * no baja la calificación, pero entre dos opciones parecidas gana la que va justo a lo que pediste (una que se ve
   * mucho mejor, a un nivel de distancia, todavía puede ganar).
   */
  formalityDistance: 0.1,
  /** Solo para elegir en La Cabina, por prenda usada hace menos de 3 días: desempata, no le gana al estilo. */
  recent: 0.02,
  /** Solo para elegir en La Cabina, por cada cosa que no va con el clima del día. */
  weather: 0.06,
} as const;

/** Formalidad: prendas del mismo nivel 1; mezclar niveles vecinos se vale y casi no resta. */
const FORMALITY_COHERENCE = { same: 1, neighbors: 0.85 } as const;

/** Qué tanto llama la atención el outfit. */
export type InterestKind = "color" | "estampado" | "contraste" | "tonal_elegante" | "plano" | "sin_detalle";
const INTEREST_VALUES: Readonly<Record<InterestKind, number>> = {
  color: 1,
  estampado: 1,
  contraste: 0.85,
  tonal_elegante: 0.85,
  plano: 0.45,
  sin_detalle: 0.3,
};

/** Tus colores: cada señal vale 1 si se cumple y esto si no (un favorito o un color que favorece tu subtono). */
export const PALETTE_MISS = 0.6;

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
  /** Formalidad promedio de la ropa (0 = formal … 3 = casual). */
  averageFormality: number;
  /** Los niveles de formalidad de su ropa, del más formal al más casual (sin repetir). */
  formalityLevels: Formality[];
  /** Cuántos niveles hay entre la prenda más formal y la más casual (0 = todas del mismo nivel). */
  formalitySpread: number;
  /** Cuántos niveles se aleja el promedio de la formalidad pedida (solo cuenta para elegir en La Cabina). */
  formalityDistance: number;
  hasShoes: boolean;
  /** Prendas principales (arriba, abajo, una pieza o capa) con estampado protagonista. */
  printedIds: string[];
  /** Gorra o calzado estampado que se suma a otro estampado (resta un poco). */
  busyPrintIds: string[];
  occasion: Occasion | null;
  /** Prendas etiquetadas para la ocasión, sin etiquetas de ocasión, para otras ocasiones y que no lucen para esta. */
  occasionIds: { match: string[]; untagged: string[]; other: string[]; discouraged: string[]; banned: string[] };
  interest: { kind: InterestKind; contrast: number };
  /** Prendas gastadas (4/10 o menos, o "vieja") y si la ocasión o el look es arreglado (entonces restan aparte). */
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
  /** Las señales de "tus colores": true si se cumple, false si no, null si no aplica (no hay favoritos o subtono). */
  palette: { favorite: boolean | null; undertone: boolean | null };
  /** Prendas usadas hace menos de 3 días (solo cuentan en `score`: La Cabina prefiere rotar). */
  recentIds: string[];
  /** Lo que no va con el clima del día (solo cuenta en `score`). */
  weatherIssues: Array<{ kind: WeatherIssueKind; id: string | null }>;
};

export type RuleCheck = {
  ok: boolean;
  /** Para elegir opciones en La Cabina: incluye la formalidad pedida, la rotación y el clima (0 a 1). */
  score: number;
  /** El outfit en sí, sin la formalidad pedida, la rotación ni el clima (0 a 1): es la calificación que se muestra. */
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
  prints: { main: number; small: number },
  context: { formal: boolean; wantsFocal: boolean },
): { value: number; kind: InterestKind; contrast: number } {
  const main = [items.top, items.bottom, items.onepiece, items.outerwear];
  if (main.filter(Boolean).length < 2) main.push(items.footwear);
  const light = main
    .map((id) => (id ? byId.get(id) : undefined))
    .filter((entry): entry is RuleEntry => entry != null && entry.item.colorFamilies.length > 0)
    .map((entry) => lightnessOf(entry.item.colorFamilies[0]));
  const contrast = light.length >= 2 ? Math.max(...light) - Math.min(...light) : 0;
  const result = (kind: InterestKind) => ({ value: INTEREST_VALUES[kind], kind, contrast });
  // Cualquier color protagonista atrae la mirada; si son demasiados, eso ya lo resta la armonía de color.
  if (colors.accents.length > 0) return result("color");
  // Un estampado protagonista (o, si la ropa es lisa, el de la gorra o el calzado) atrae la mirada.
  if (prints.main === 1 || (prints.main === 0 && prints.small > 0)) return result("estampado");
  if (context.wantsFocal) return result("sin_detalle");
  if (contrast >= 0.35) return result("contraste");
  if (context.formal) return result("tonal_elegante");
  return result("plano");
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

/** Tus colores: si lleva alguno de tus favoritos y si lo que va cerca de la cara favorece tu subtono. */
function palettePart(
  clothes: ReadonlyArray<RuleEntry>,
  profile: RuleRequest["profile"],
): { value: number | null; favoriteIds: string[]; avoidedIds: string[]; flatteringIds: string[]; undertone: "frio" | "calido" | null; signals: ScoreBreakdown["palette"] } {
  const avoided = new Set(profile.avoidColors);
  const favorite = new Set(profile.favoriteColors);
  const avoidedIds: string[] = [];
  const favoriteIds: string[] = [];
  for (const entry of clothes) {
    const families = entry.item.colorFamilies;
    if (families.some((family) => avoided.has(family))) avoidedIds.push(entry.item.id);
    else if (families.some((family) => favorite.has(family))) favoriteIds.push(entry.item.id);
  }
  const undertone = undertoneOf(profile.undertone);
  // Cerca de la cara, cada prenda con un color que cuenta para el subtono (negro, blanco y mezclilla van con los dos).
  const nearFace = clothes
    .filter((entry) => FACE_CATEGORIES.has(entry.category))
    .map((entry) => ({ id: entry.item.id, hit: undertoneSignal(entry.item.colorFamilies[0], undertone) }))
    .filter((face) => face.hit != null);
  const flatteringIds = nearFace.filter((face) => face.hit).map((face) => face.id);
  const signals: ScoreBreakdown["palette"] = {
    favorite: favorite.size ? favoriteIds.length > 0 : null,
    undertone: nearFace.length ? flatteringIds.length > 0 : null,
  };
  const values = [signals.favorite, signals.undertone].filter((signal): signal is boolean => signal != null).map((hit) => (hit ? 1 : PALETTE_MISS));
  const value = values.length ? values.reduce((sum, item) => sum + item, 0) / values.length : null;
  return { value, favoriteIds, avoidedIds, flatteringIds, undertone, signals };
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
  const spread = ranks.length ? Math.max(...ranks) - Math.min(...ranks) : 0;
  if (spread > 1) broken.push(HARD_RULES.opposite);
  const average = ranks.length ? ranks.reduce((sum, rank) => sum + rank, 0) / ranks.length : wanted;
  const distance = Math.abs(average - wanted);
  if (distance > 1) broken.push(HARD_RULES.formality);
  const printed = clothes.filter((entry) => !QUIET_PATTERNS.has(entry.item.pattern));
  const printedMain = printed.filter((entry) => !SMALL_CATEGORIES.has(entry.category));
  const printedSmall = printed.filter((entry) => SMALL_CATEGORIES.has(entry.category));
  if (printedMain.length > 1) broken.push(HARD_RULES.prints);
  // Una gorra o un calzado estampado está bien como único estampado; junto a otro, compite un poco.
  const busyPrints = printedMain.length ? printedSmall : printedSmall.slice(1);
  if (request.season === "verano" && items.outerwear && byId.get(items.outerwear)?.item.type === "abrigo") {
    broken.push(HARD_RULES.coat);
  }
  const occasionScore = occasionPart(clothes, occasion);
  if (occasionScore.ids.banned.length) broken.push(HARD_RULES.occasion);
  const hasShoes = Boolean(items.footwear && byId.has(items.footwear));
  if (request.requireShoes && !hasShoes) broken.push(HARD_RULES.shoes);

  // Partes del puntaje. Lo arreglado (para el estado y lo tonal) sale de la ropa y la ocasión, no de lo pedido.
  const ownLevel = Math.round(average);
  const colors = analyzeColors(clothes);
  const formal = ownLevel <= FORMALITY_RANK.semi_formal || occasion === "trabajo";
  const dressy = ownLevel <= FORMALITY_RANK.semi_formal || occasionRule?.dressy === true;
  const interest = interestPart(items, byId, colors, { main: printedMain.length, small: printedSmall.length }, {
    formal,
    wantsFocal: occasionRule?.wantsFocal === true,
  });
  const conditionValues = clothes.map((entry) => conditionValue(entry.item));
  const proportion = proportionPart(items, byId, request.profile.fitPreference);
  const palette = palettePart(clothes, request.profile);
  const parts: Record<ScorePartKey, number | null> = {
    colors: colors.harmony,
    formality: spread === 0 ? FORMALITY_COHERENCE.same : spread === 1 ? FORMALITY_COHERENCE.neighbors : 0,
    occasion: occasionScore.value,
    shoes: hasShoes ? 1 : 0,
    interest: interest.value,
    palette: palette.value,
    condition: conditionValues.length ? Math.min(...conditionValues) : null,
    proportion: proportion.value,
  };
  const activeWeight = SCORE_PART_KEYS.reduce((sum, key) => sum + (parts[key] == null ? 0 : SCORE_WEIGHTS[key]), 0);
  const maxPoints = Object.fromEntries(
    SCORE_PART_KEYS.map((key) => [key, parts[key] == null ? 0 : (10 * SCORE_WEIGHTS[key]) / activeWeight]),
  ) as Record<ScorePartKey, number>;
  const base = SCORE_PART_KEYS.reduce((sum, key) => sum + (maxPoints[key] / 10) * (parts[key] ?? 0), 0);

  // Ajustes
  const wornOutIds = clothes.filter((entry) => isWornOut(entry.item)).map((entry) => entry.item.id);
  const flawedIds = clothes.filter((entry) => isFlawed(entry.item)).map((entry) => entry.item.id);
  const adjustments =
    -SCORE_ADJUSTMENTS.avoided * palette.avoidedIds.length -
    (dressy ? SCORE_ADJUSTMENTS.wornOut * wornOutIds.length + SCORE_ADJUSTMENTS.flawed * flawedIds.length : 0) -
    SCORE_ADJUSTMENTS.discouraged * occasionScore.ids.discouraged.length -
    SCORE_ADJUSTMENTS.busyPrint * busyPrints.length;

  const recentIds = clothes
    .filter((entry) => entry.item.lastWorn != null && daysBetween(entry.item.lastWorn, request.today) < 3)
    .map((entry) => entry.item.id);
  const issues = weatherIssues(clothes, request.weather);

  const style = clamp01(base + adjustments);
  return {
    ok: broken.length === 0,
    score: clamp01(
      style -
        SCORE_ADJUSTMENTS.formalityDistance * distance -
        SCORE_ADJUSTMENTS.recent * recentIds.length -
        SCORE_ADJUSTMENTS.weather * issues.length,
    ),
    styleScore: style,
    broken,
    breakdown: {
      parts,
      maxPoints,
      colors,
      averageFormality: average,
      formalityLevels: [...new Set(clothes.map((entry) => entry.item.formality))].sort((a, b) => FORMALITY_RANK[a] - FORMALITY_RANK[b]),
      formalitySpread: spread,
      formalityDistance: distance,
      hasShoes,
      printedIds: printedMain.map((entry) => entry.item.id),
      busyPrintIds: busyPrints.map((entry) => entry.item.id),
      occasion,
      occasionIds: occasionScore.ids,
      interest: { kind: interest.kind, contrast: interest.contrast },
      wornOutIds,
      flawedIds,
      dressy,
      proportion: proportion.kind,
      avoidedIds: palette.avoidedIds,
      favoriteIds: palette.favoriteIds,
      flatteringIds: palette.flatteringIds,
      undertone: palette.undertone,
      palette: palette.signals,
      recentIds,
      weatherIssues: issues,
    },
  };
}
