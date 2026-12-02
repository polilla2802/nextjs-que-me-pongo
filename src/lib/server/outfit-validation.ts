import "server-only";
import {
  EMPTY_OUTFIT,
  MAX_ACCESSORIES,
  OUTFIT_SLOTS,
  outfitSignature,
  placeInOutfit,
  type AiOutfits,
  type MissingPiece,
  type OutfitItems,
  type SuggestedOutfit,
} from "@/lib/schemas/outfit";
import type { CatalogEntry } from "./prompts/outfits";

export const MAX_SUGGESTED_OUTFITS = 3;

function clip(text: string, max: number): string {
  const clean = text.trim().replace(/\s+/g, " ");
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

type Context = {
  byAlias: ReadonlyMap<string, CatalogEntry>;
  /** Prendas con candado (deben quedar en todos los outfits). */
  locked: ReadonlyArray<CatalogEntry>;
  /** Ids reales que no se deben usar. */
  avoidIds: ReadonlySet<string>;
  /** Firmas de los outfits que ya vio, para no repetirlos. */
  previousSignatures: ReadonlySet<string>;
  /** Cuántos outfits devolver como máximo (por defecto 3). */
  limit?: number;
};

/** Si la IA se cuela un id ("la playera p3"), lo cambia por el nombre de la prenda. */
export function replaceAliases(text: string, byAlias: ReadonlyMap<string, CatalogEntry>): string {
  return text.replace(/\(?\b[pP](\d{1,4})\b\)?/g, (match, digits: string) => {
    const entry = byAlias.get(`p${digits}`);
    return entry ? entry.item.name : match;
  });
}

function resolve(alias: string | null, ctx: Context): CatalogEntry | null {
  if (!alias) return null;
  const entry = ctx.byAlias.get(alias.trim().toLowerCase());
  if (!entry || ctx.avoidIds.has(entry.item.id)) return null;
  return entry;
}

/**
 * Convierte la respuesta de la IA en outfits válidos: solo prendas del catálogo, cada una en el lugar
 * de su categoría, base completa (arriba + abajo o una pieza), candados respetados y sin repetidos.
 */
export function sanitizeOutfits(raw: AiOutfits, ctx: Context): { outfits: SuggestedOutfit[]; missingPieces: MissingPiece[]; note: string | null } {
  const outfits: SuggestedOutfit[] = [];
  const repeats: SuggestedOutfit[] = [];
  const seen = new Set<string>();

  for (const [index, candidate] of raw.outfits.entries()) {
    const slot = (name: (typeof OUTFIT_SLOTS)[number]) => {
      const entry = resolve(candidate[name], ctx);
      return entry && entry.category === name ? entry : null;
    };
    const top = slot("top");
    const bottom = slot("bottom");
    const onepiece = slot("onepiece");

    let items: OutfitItems = EMPTY_OUTFIT;
    const place = (entry: CatalogEntry | null) => {
      if (entry) items = placeInOutfit(items, { id: entry.item.id, category: entry.category });
    };
    // Si la IA manda arriba + abajo y además una pieza, gana el par completo.
    if (top && bottom) {
      place(top);
      place(bottom);
    } else if (onepiece) {
      place(onepiece);
    } else {
      place(top);
      place(bottom);
    }
    place(slot("outerwear"));
    place(slot("footwear"));
    place(slot("headwear"));
    const accessories = [
      ...new Map(
        candidate.accessories
          .map((alias) => resolve(alias, ctx))
          .filter((entry): entry is CatalogEntry => entry?.category === "accessory")
          .map((entry) => [entry.item.id, entry]),
      ).values(),
    ].slice(0, MAX_ACCESSORIES);
    accessories.forEach(place);
    ctx.locked.forEach(place);

    const complete = Boolean((items.top && items.bottom) || items.onepiece);
    const signature = outfitSignature(items);
    if (!complete || seen.has(signature)) continue;
    seen.add(signature);

    const outfit: SuggestedOutfit = {
      title: clip(replaceAliases(candidate.title, ctx.byAlias), 60) || `Opción ${index + 1}`,
      items,
      explanation: clip(replaceAliases(candidate.explanation, ctx.byAlias), 600),
      tips: candidate.tips
        .map((tip) => clip(replaceAliases(tip, ctx.byAlias), 160))
        .filter(Boolean)
        .slice(0, 3),
    };
    (ctx.previousSignatures.has(signature) ? repeats : outfits).push(outfit);
  }

  // Solo si la IA repitió todo, se muestran los repetidos antes que nada.
  const result = (outfits.length ? outfits : repeats).slice(0, ctx.limit ?? MAX_SUGGESTED_OUTFITS);
  const seenPieces = new Set<string>();
  const missingPieces: MissingPiece[] = [];
  for (const piece of raw.missingPieces) {
    const description = clip(piece.description, 80);
    const key = description.toLowerCase();
    if (!description || seenPieces.has(key)) continue;
    seenPieces.add(key);
    missingPieces.push({ category: piece.category, description });
    if (missingPieces.length === 3) break;
  }
  const note = raw.note ? clip(replaceAliases(raw.note, ctx.byAlias), 300) || null : null;
  return { outfits: result, missingPieces, note };
}
