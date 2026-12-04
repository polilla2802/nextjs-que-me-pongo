import type { ClothingLine } from "@/lib/schemas/enums";

/**
 * Todo lo de SHEIN vive aquí: si algún día se conecta un catálogo real, solo cambia este módulo.
 * Por ahora la app no consulta SHEIN: arma links a su buscador (sin scraping).
 */

export const SHEIN_SITE = "https://www.shein.com.mx";

/** Palabras que ya dicen la sección; si la búsqueda trae una, no se agrega otra. */
const LINE_WORDS = /\b(hombres?|mujer(es)?|dama|damas|caballero|caballeros|niñ[oa]s?)\b/i;

/**
 * Lo que se escribe en el buscador de SHEIN: la búsqueda limpia y, si la persona compra de una sola sección,
 * "hombre" o "mujer" al final (así no salen prendas de la otra sección).
 * Las diagonales y signos de URL se cambian por espacios: dentro de la ruta romperían la búsqueda.
 */
export function sheinSearchQuery(query: string, line?: ClothingLine | null): string {
  const clean = query
    .normalize("NFC")
    .replace(/[/\\?#%&+]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
    .trim();
  if (!clean) return "";
  if ((line === "hombre" || line === "mujer") && !LINE_WORDS.test(clean)) return `${clean} ${line}`;
  return clean;
}

/**
 * Link al buscador de shein.com.mx: `https://www.shein.com.mx/pdsearch/<búsqueda>/`.
 * Formato comprobado el 3 de diciembre de 2026: esa ruta existe (una ruta inventada da 404). Sin búsqueda, la portada.
 */
export function buildSheinSearchUrl(query: string, line?: ClothingLine | null): string {
  const text = sheinSearchQuery(query, line);
  return text ? `${SHEIN_SITE}/pdsearch/${encodeURIComponent(text)}/` : `${SHEIN_SITE}/`;
}
