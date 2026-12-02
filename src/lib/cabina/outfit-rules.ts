import { daysBetween } from "@/lib/dates";
import type { AiCatalogItem, OutfitsRequest } from "@/lib/schemas/api";
import { COLOR_FAMILY_INFO, FORMALITIES, type ColorFamily, type Formality, type GarmentCategory } from "@/lib/schemas/enums";
import { outfitGarmentIds, type OutfitItems } from "@/lib/schemas/outfit";

/**
 * Capa 1 de La Cabina: reglas de moda en código. Corren en el servidor y en el navegador (sin IA, sin costo).
 * - `prefilterCatalog` quita lo que no puede ir antes de llamar a Sonnet (menos tokens, menos errores).
 * - `scoreOutfit` revisa cada outfit que propone Sonnet: descarta los que rompen una regla dura
 *   y da un puntaje de 0 a 1 para quedarse con los mejores.
 */

/** Lo que las reglas necesitan de cada prenda: su ficha de texto y su categoría. */
export type RuleEntry = { item: AiCatalogItem; category: GarmentCategory };

/** formal = 0 … casual = 3. Vecinos (diferencia 1) se pueden mezclar; opuestos no. */
const FORMALITY_RANK: Readonly<Record<Formality, number>> = Object.fromEntries(
  FORMALITIES.map((formality, index) => [formality, index]),
) as Record<Formality, number>;

/** Colores que funcionan como base y combinan con casi todo. */
const NEUTRALS: ReadonlySet<ColorFamily> = new Set(["negro", "blanco", "gris", "caqui", "beige", "marron", "azul_marino"]);

/** Estampados que no compiten entre sí (la mezclilla y las texturas se leen como lisos). */
const QUIET_PATTERNS = new Set(["liso", "mezclilla", "texturizado"]);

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
function accentColor(entry: RuleEntry): ColorFamily | null {
  if (entry.item.pattern === "mezclilla") return null;
  return entry.item.colorFamilies.find((family) => !NEUTRALS.has(family)) ?? null;
}

/** 1 = armonía clara, 0.2 = demasiados colores. */
export function colorHarmony(entries: ReadonlyArray<RuleEntry>): number {
  const accents = [...new Set(entries.map(accentColor).filter((family): family is ColorFamily => family != null))];
  if (accents.includes("multicolor")) return accents.length === 1 ? 0.9 : 0.4;
  if (accents.length <= 1) return 1;
  if (accents.length > 3) return 0.2;
  let total = 0;
  let pairs = 0;
  for (let i = 0; i < accents.length; i += 1) {
    for (let j = i + 1; j < accents.length; j += 1) {
      const d = hueDistance(hueOf(accents[i]), hueOf(accents[j]));
      // análogos · complementarios · tríada · choque
      total += d <= 35 ? 0.9 : Math.abs(d - 180) <= 25 ? 0.8 : Math.abs(d - 120) <= 20 ? 0.65 : 0.3;
      pairs += 1;
    }
  }
  return (total / pairs) * (accents.length === 3 ? 0.85 : 1);
}

type Request = Pick<OutfitsRequest, "formality" | "season" | "today" | "profile">;

/** Quita prendas fuera de temporada o de una formalidad opuesta. Las prendas con candado siempre se quedan. */
export function prefilterCatalog<T extends RuleEntry>(
  entries: ReadonlyArray<T>,
  request: Pick<Request, "formality" | "season">,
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

export type RuleCheck = { ok: boolean; score: number; broken: string[] };

/** Revisa un outfit ya armado (después de `sanitizeOutfits`). */
export function scoreOutfit(items: OutfitItems, byId: ReadonlyMap<string, RuleEntry>, request: Request): RuleCheck {
  const entries = outfitGarmentIds(items)
    .map((id) => byId.get(id))
    .filter((entry): entry is RuleEntry => entry != null);
  const clothes = entries.filter((entry) => entry.category !== "accessory");
  const broken: string[] = [];

  // Reglas duras
  const ranks = clothes.map((entry) => FORMALITY_RANK[entry.item.formality]);
  if (Math.max(...ranks) - Math.min(...ranks) > 1) broken.push("mezcla formalidades opuestas");
  const wanted = FORMALITY_RANK[request.formality];
  const average = ranks.reduce((sum, rank) => sum + rank, 0) / ranks.length;
  if (Math.abs(average - wanted) > 1) broken.push("no corresponde a la formalidad pedida");
  if (clothes.filter((entry) => !QUIET_PATTERNS.has(entry.item.pattern)).length > 1) broken.push("más de un estampado protagonista");
  if (request.season === "verano" && items.outerwear && byId.get(items.outerwear)?.item.type === "abrigo") {
    broken.push("abrigo en verano");
  }

  // Reglas blandas
  const harmony = colorHarmony(clothes);
  const avoided = new Set(request.profile.avoidColors);
  const favorite = new Set(request.profile.favoriteColors);
  const colorPrefs =
    clothes.reduce((sum, entry) => {
      const families = entry.item.colorFamilies;
      if (families.some((family) => avoided.has(family))) return sum - 0.15;
      if (families.some((family) => favorite.has(family))) return sum + 0.05;
      return sum;
    }, 0);
  const formalityFit = 1 - Math.min(1, Math.abs(average - wanted));
  const recentlyWorn = clothes.filter(
    (entry) => entry.item.lastWorn != null && daysBetween(entry.item.lastWorn, request.today) < 3,
  ).length;
  const hasShoes = items.footwear ? 1 : 0;

  const score = 0.5 * harmony + 0.25 * formalityFit + 0.1 * hasShoes + 0.15 + colorPrefs - 0.1 * recentlyWorn;
  return { ok: broken.length === 0, score: Math.max(0, Math.min(1, score)), broken };
}
