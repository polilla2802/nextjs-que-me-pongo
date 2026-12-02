import { daysBetween } from "@/lib/dates";
import type { AiCatalogItem, OutfitsRequest } from "@/lib/schemas/api";
import { COLOR_FAMILY_INFO, FORMALITIES, type ColorFamily, type Formality, type GarmentCategory } from "@/lib/schemas/enums";
import { outfitGarmentIds, type OutfitItems } from "@/lib/schemas/outfit";

/**
 * Capa 1 de La Cabina: reglas de moda en código. Corren en el servidor y en el navegador (sin IA, sin costo).
 * - `prefilterCatalog` quita lo que no puede ir antes de llamar a Sonnet (menos tokens, menos errores).
 * - `scoreOutfit` revisa cada outfit que propone Sonnet: descarta los que rompen una regla dura
 *   y da un puntaje de 0 a 1 para quedarse con los mejores. Con el mismo puntaje se califican
 *   los outfits armados a mano ("Analizar mi outfit").
 */

/** Lo que las reglas necesitan de cada prenda: su ficha de texto y su categoría. */
export type RuleEntry = { item: AiCatalogItem; category: GarmentCategory };

/** Para qué se arma el outfit. Del perfil solo importan los colores favoritos y los que evita. */
export type RuleRequest = Pick<OutfitsRequest, "formality" | "season" | "today"> & {
  profile: Pick<OutfitsRequest["profile"], "favoriteColors" | "avoidColors">;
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
} as const;

function hueOf(family: ColorFamily): number {
  const hex = COLOR_FAMILY_INFO[family].hex.slice(1);
  const [r, g, b] = [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  if (delta === 0) return 0;
  const hue = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return (hue * 60 + 360) % 360;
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
  if (Math.abs(d - 180) <= 25) return { value: 0.8, relation: "complementarios" };
  if (Math.abs(d - 120) <= 20) return { value: 0.65, relation: "triada" };
  return { value: 0.3, relation: "choque" };
}

/** Armonía de color (1 = clara, 0.2 = demasiados colores), qué colores protagonizan y cómo se llevan. */
export function analyzeColors(entries: ReadonlyArray<RuleEntry>): ColorAnalysis {
  const accents = [...new Set(entries.map(accentColor).filter((family): family is ColorFamily => family != null))];
  if (accents.includes("multicolor")) return { harmony: accents.length === 1 ? 0.9 : 0.4, accents, relation: "multicolor" };
  if (accents.length === 0) return { harmony: 1, accents, relation: "neutros" };
  if (accents.length === 1) return { harmony: 1, accents, relation: "un_color" };
  if (accents.length > 3) return { harmony: 0.2, accents, relation: "demasiados" };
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
  return { harmony: (total / pairs) * (accents.length === 3 ? 0.85 : 1), accents, relation };
}

/** 1 = armonía clara, 0.2 = demasiados colores. */
export function colorHarmony(entries: ReadonlyArray<RuleEntry>): number {
  return analyzeColors(entries).harmony;
}

/** Quita prendas fuera de temporada o de una formalidad opuesta. Las prendas con candado siempre se quedan. */
export function prefilterCatalog<T extends RuleEntry>(
  entries: ReadonlyArray<T>,
  request: Pick<RuleRequest, "formality" | "season">,
  lockedIds: ReadonlySet<string>,
): T[] {
  const wanted = FORMALITY_RANK[request.formality];
  return entries.filter(({ item, category }) => {
    if (lockedIds.has(item.id)) return true;
    if (request.season && item.seasons.length > 0 && !item.seasons.includes(request.season)) return false;
    // Los accesorios no se filtran por formalidad. El resto, calzado incluido, debe quedar a 1 nivel de lo pedido:
    // en scoreOutfit cualquier prenda más lejos rompe una regla dura, así que mandarla a Sonnet solo gastaría tokens.
    if (category === "accessory") return true;
    return Math.abs(FORMALITY_RANK[item.formality] - wanted) <= 1;
  });
}

/** De dónde sale el puntaje, para explicarlo en pantalla. */
export type ScoreBreakdown = {
  /** Vale la mitad del puntaje. */
  colors: ColorAnalysis;
  /** 0 a 1; vale una cuarta parte. */
  formalityFit: number;
  /** Formalidad promedio de la ropa (0 = formal … 3 = casual). */
  averageFormality: number;
  hasShoes: boolean;
  /** Prendas con estampado protagonista. */
  printedIds: string[];
  /** Prendas con un color que la persona evita (−0.15 c/u) o con uno de sus favoritos (+0.05 c/u). */
  avoidedIds: string[];
  favoriteIds: string[];
  /** Prendas usadas hace menos de 3 días (−0.1 c/u en `score`: La Cabina prefiere rotar). */
  recentIds: string[];
};

export type RuleCheck = {
  ok: boolean;
  /** Para elegir opciones en La Cabina: incluye la rotación (0 a 1). */
  score: number;
  /** El outfit en sí, sin la rotación (0 a 1): es la calificación que se muestra. */
  styleScore: number;
  broken: string[];
  breakdown: ScoreBreakdown;
};

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

/** Revisa un outfit ya armado (después de `sanitizeOutfits`, o uno hecho a mano). */
export function scoreOutfit(items: OutfitItems, byId: ReadonlyMap<string, RuleEntry>, request: RuleRequest): RuleCheck {
  const entries = outfitGarmentIds(items)
    .map((id) => byId.get(id))
    .filter((entry): entry is RuleEntry => entry != null);
  const clothes = entries.filter((entry) => entry.category !== "accessory");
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

  // Reglas blandas
  const colors = analyzeColors(clothes);
  const avoided = new Set(request.profile.avoidColors);
  const favorite = new Set(request.profile.favoriteColors);
  const avoidedIds: string[] = [];
  const favoriteIds: string[] = [];
  for (const entry of clothes) {
    const families = entry.item.colorFamilies;
    if (families.some((family) => avoided.has(family))) avoidedIds.push(entry.item.id);
    else if (families.some((family) => favorite.has(family))) favoriteIds.push(entry.item.id);
  }
  const colorPrefs = 0.05 * favoriteIds.length - 0.15 * avoidedIds.length;
  const formalityFit = 1 - Math.min(1, Math.abs(average - wanted));
  const recentIds = clothes
    .filter((entry) => entry.item.lastWorn != null && daysBetween(entry.item.lastWorn, request.today) < 3)
    .map((entry) => entry.item.id);
  const hasShoes = Boolean(items.footwear && byId.has(items.footwear));

  const style = 0.5 * colors.harmony + 0.25 * formalityFit + 0.1 * (hasShoes ? 1 : 0) + 0.15 + colorPrefs;
  return {
    ok: broken.length === 0,
    score: clamp01(style - 0.1 * recentIds.length),
    styleScore: clamp01(style),
    broken,
    breakdown: {
      colors,
      formalityFit,
      averageFormality: average,
      hasShoes,
      printedIds: printed.map((entry) => entry.item.id),
      avoidedIds,
      favoriteIds,
      recentIds,
    },
  };
}
