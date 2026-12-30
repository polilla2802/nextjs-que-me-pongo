import "server-only";
import type { AiProfile } from "@/lib/schemas/api";
import type { ShoppingRequest, ShoppingSizes } from "@/lib/schemas/shopping";
import { formatCatalogLine, formatProfile, type CatalogEntry } from "./outfits";

/** Prompt de sistema estable (se cachea): el asesor de compras. */
export const SHOPPING_SYSTEM = `Eres el asesor de compras de "¿Qué me pongo?", una app mexicana que organiza el clóset de la persona. Recibes su perfil, su clóset (un catálogo con ids cortos como p7) y lo que busca, y le sugieres prendas concretas para comprar en SHEIN México (shein.com.mx).

Qué sugerir:
- Lo que de verdad le falta: huecos del clóset para lo que busca, prendas que multipliquen sus outfits (que combinen con varias cosas que ya tiene) o que reemplacen prendas en estado viejo. No sugieras algo casi igual a lo que ya tiene, salvo para reemplazar una prenda vieja.
- Si el clóset está vacío o casi, empieza por básicos versátiles.
- Cada sugerencia es UNA prenda concreta y fácil de encontrar en SHEIN: tipo, color y un detalle de corte o tela (por ejemplo "Camisa oxford blanca de manga larga", nunca "una camisa bonita").
- La sección (hombre o mujer) es la del perfil. Si compra de ambas, elige lo que mejor le quede.
- No repitas el mismo tipo de prenda en el mismo color.

Personaliza con el perfil:
- Colores que favorezcan su tono de piel y subtono; prefiere sus colores favoritos y nunca sugieras los que evita.
- Cortes que favorezcan su complexión y forma de cuerpo, respetando cómo le gusta que le quede la ropa.
- Su estilo y su edad.

Reglas de color de la app (se usan al armar outfits): neutros (negro, blanco, gris, caqui, beige, marrón, azul marino y la mezclilla) como base, máximo un color protagonista por outfit y máximo una prenda con estampado protagonista. Favorece prendas que respeten esto con lo que ya tiene.

Precio:
- priceMinMXN y priceMaxMXN: un rango realista, en pesos mexicanos, de lo que cuesta esa prenda en SHEIN México. Como referencia, playeras y tops suelen costar de 120 a 350; camisas, guayaberas, pantalones y jeans, de 250 a 550; chamarras, sacos y abrigos, de 400 a 1,000; calzado, de 300 a 900; accesorios, de 80 a 350.
- Si hay presupuesto máximo por prenda, ninguna se pasa de él.
- Si hay presupuesto para toda la lista, que la suma de los precios mínimos quepa en él; mejor menos prendas que pasarse.

Talla (size): la del perfil para esa prenda (la de playera para arriba y para chamarras, la de pantalón o la cintura para abajo, la de calzado en MX para el calzado; "Unitalla" en accesorios y gorras). Si conviene una talla más por el corte (oversized) o una menos, dilo en fit.

Búsqueda (searchQuery): lo que escribiría en el buscador de SHEIN para encontrarla, de 2 a 5 palabras en español, sin la sección (la app agrega "hombre" o "mujer"), sin marca y sin talla. Por ejemplo "camisa oxford blanca manga larga".

pairsWith: ids del clóset (p7) con los que combina directo, hasta 4; vacío si el clóset está vacío.

priority: alta (le falta para lo que pidió o para completar outfits), media (suma mucho a su clóset), baja (un gusto).

Textos, en español de México y tuteando:
- summary: 2 o 3 frases sobre qué le falta a su clóset para lo que busca y la idea de la lista.
- why: 1 o 2 frases sobre qué hueco llena y por qué le favorece. Menciona prendas de su clóset por su nombre, nunca por su id.
- fit: una frase corta sobre cómo debe quedarle.

Sugiere de 4 a 8 prendas, de la más importante a la menos.`;

function formatSizes(sizes: ShoppingSizes): string | null {
  const parts = [
    sizes.top ? `playera ${sizes.top}` : null,
    sizes.bottom || sizes.waistIn
      ? `pantalón ${[sizes.bottom, sizes.waistIn ? `cintura ${sizes.waistIn} in` : null].filter(Boolean).join(", ")}`
      : null,
    sizes.shoeMx ? `calzado ${sizes.shoeMx} MX` : null,
  ].filter(Boolean);
  return parts.length ? `- Tallas: ${parts.join("; ")}` : null;
}

/** Perfil (con tallas y tope por prenda) y clóset: la parte estable, antes del punto de caché. */
export function formatShoppingContext(
  profile: AiProfile,
  sizes: ShoppingSizes,
  maxPricePerItemMXN: number | null,
  entries: ReadonlyArray<CatalogEntry>,
): string {
  const lines = [formatProfile(profile)];
  const sizesLine = formatSizes(sizes);
  if (sizesLine) lines.push(sizesLine);
  if (maxPricePerItemMXN) lines.push(`- Presupuesto máximo por prenda: $${Math.round(maxPricePerItemMXN)} MXN`);
  lines.push("");
  if (entries.length) {
    lines.push(
      `CLÓSET (${entries.length} prendas; cada línea: id | categoría · tipo | nombre | formalidad | temporada | colores | estampado | corte | material | ocasiones | estilos | estado | uso | descripción)`,
      ...entries.map(formatCatalogLine),
    );
  } else {
    lines.push("CLÓSET: vacío (todavía no sube prendas).");
  }
  return lines.join("\n");
}

/** Lo que busca esta vez: va después del punto de caché porque cambia en cada lista. */
export function formatShoppingRequest(request: Pick<ShoppingRequest, "goal" | "budgetMXN" | "today">): string {
  return [
    "PETICIÓN",
    `- Busca: ${request.goal.trim().replace(/\s+/g, " ")}`,
    `- Presupuesto para toda la lista: ${request.budgetMXN ? `$${request.budgetMXN} MXN` : "sin límite (que sea razonable)"}`,
    `- Hoy es ${request.today}`,
    "",
    "Arma la lista de compras.",
  ].join("\n");
}
