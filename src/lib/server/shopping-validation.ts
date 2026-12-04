import "server-only";
import { GARMENT_TYPES } from "@/lib/schemas/enums";
import {
  MAX_PAIRS_WITH,
  MAX_SHOPPING_SUGGESTIONS,
  type AiShopping,
  type ShoppingSuggestion,
} from "@/lib/schemas/shopping";
import { replaceAliases } from "./outfit-validation";
import type { CatalogEntry } from "./prompts/outfits";

function clip(text: string, max: number): string {
  const clean = text.trim().replace(/\s+/g, " ");
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/** Precio más alto que se acepta (una prenda de SHEIN de más de esto es un error de la IA). */
const MAX_PRICE_MXN = 20_000;

/** Redondea a decenas, como los precios de la tienda; null si no tiene sentido. */
function cleanPrice(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0 || value > MAX_PRICE_MXN) return null;
  return Math.max(10, Math.round(value / 10) * 10);
}

function cleanRange(min: number, max: number): { priceMinMXN: number | null; priceMaxMXN: number | null } {
  const low = cleanPrice(min);
  const high = cleanPrice(max);
  if (low == null && high == null) return { priceMinMXN: null, priceMaxMXN: null };
  // Si solo uno tiene sentido, el rango es ese precio; si vienen al revés, se voltean.
  const a = low ?? high!;
  const b = high ?? low!;
  return { priceMinMXN: Math.min(a, b), priceMaxMXN: Math.max(a, b) };
}

/** Lo que se escribe en el buscador: sin ids ni comillas; si viene vacío, el nombre de la prenda. */
function cleanQuery(query: string, name: string): string {
  const text = clip(query.replace(/["'«»“”]/g, " ").replace(/\b[pP]\d{1,4}\b/g, " "), 60);
  return text || clip(name, 60);
}

/**
 * Convierte la respuesta de la IA en una lista válida: nombres únicos, categoría según el tipo,
 * precios con sentido, solo prendas del clóset que existen y textos sin ids.
 */
export function sanitizeShopping(
  raw: AiShopping,
  byAlias: ReadonlyMap<string, CatalogEntry>,
): { summary: string; suggestions: ShoppingSuggestion[] } {
  const seen = new Set<string>();
  const suggestions: ShoppingSuggestion[] = [];

  for (const candidate of raw.suggestions) {
    const name = clip(replaceAliases(candidate.name, byAlias), 80);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);

    const pairsWith = [
      ...new Set(
        candidate.pairsWith
          .map((alias) => byAlias.get(alias.trim().toLowerCase())?.item.id)
          .filter((id): id is string => id != null),
      ),
    ].slice(0, MAX_PAIRS_WITH);

    suggestions.push({
      id: `s${suggestions.length + 1}`,
      name,
      type: candidate.type,
      category: GARMENT_TYPES[candidate.type],
      formality: candidate.formality,
      colorFamily: candidate.colorFamily,
      colorName: clip(candidate.colorName, 30),
      why: clip(replaceAliases(candidate.why, byAlias), 400),
      fit: clip(replaceAliases(candidate.fit, byAlias), 160),
      size: clip(candidate.size, 20),
      ...cleanRange(candidate.priceMinMXN, candidate.priceMaxMXN),
      searchQuery: cleanQuery(candidate.searchQuery, name),
      pairsWith,
      priority: candidate.priority,
    });
    if (suggestions.length === MAX_SHOPPING_SUGGESTIONS) break;
  }

  return { summary: clip(replaceAliases(raw.summary, byAlias), 600), suggestions };
}
