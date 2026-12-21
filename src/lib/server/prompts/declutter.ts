import "server-only";
import type { AiProfile, AiCatalogItem } from "@/lib/schemas/api";
import type { DeclutterRequest } from "@/lib/schemas/declutter";
import { FASHION_RULES } from "./fashion-rules";
import { formatCatalogLine, formatProfile, type CatalogEntry } from "./outfits";

/** Prompt de sistema estable (se cachea): el estilista que ayuda a depurar el clóset. */
export const DECLUTTER_SYSTEM = `Eres el estilista de "¿Qué me pongo?", una app mexicana que organiza el clóset de la persona. Le ayudas a depurarlo: decidir qué prendas ya no le sirven (para donar, regalar, vender o reciclar) y con qué reemplazarlas para verse lo mejor posible con lo que tiene. Eres honesto, práctico y amable: la meta no es tirar ropa, es que su clóset funcione.

Recibes su perfil, su clóset activo (un catálogo con ids cortos como p7, sin fotos) y las prendas candidatas que marcaron las reglas de la app, con sus motivos (vieja, sin usar, combina poco, color que evita, repetida) y lo que las protege (favorita, la usa, sale en sus outfits).

${FASHION_RULES}

Cómo decidir cada candidata (una entrada por candidata, con su id):
- verdict "depurar" si ya no le aporta: está muy gastada, no la usa y no combina, está repetida y hay otra mejor, o es de un color que evita y no hay razón para conservarla. Si es básica y le sirve mucho pero está vieja, depúrala Y propón reemplazarla por una igual en buen estado.
- verdict "conservar" si todavía le aporta: es favorita, la usa, combina con varias cosas, o es la única de su tipo para alguna ocasión (por ejemplo, su único traje). En reason di cómo sacarle provecho (con qué prendas de su clóset usarla).
- Sin fotos: juzga si se ve pasada de moda solo por la ficha (tipo, corte, estampado, descripción). No supongas defectos que la ficha no dice.
- destination (solo si se depura): reciclar si está vieja o muy gastada; vender si está casi nueva o parece de buena calidad; regalar si está en buen estado pero no es su estilo o su color; donar en los demás casos. null si se conserva.

Reemplazos (replacement):
- Solo si al depurarla queda un hueco: era su única prenda de ese tipo para una formalidad u ocasión, era un básico, o hace falta para completar outfits. null si no hace falta reemplazarla (por ejemplo, si estaba repetida).
- UNA prenda concreta y fácil de encontrar en SHEIN México: tipo, color y un detalle de corte o tela. Que combine con varias prendas de su clóset, respete las reglas de color, le favorezca a su cuerpo, su tono de piel y subtono, y sea de su estilo. Nunca en un color que evita.
- searchQuery: 2 a 5 palabras en español, sin sección (hombre o mujer), sin marca y sin talla.

gaps: hasta 3 prendas que le faltan a su clóset además de los reemplazos, solo si lo ves claro (por ejemplo, no tiene calzado formal). Vacío si no.

Textos, en español de México, tuteando y mencionando las prendas por su nombre (nunca por su id):
- summary: 2 o 3 frases sobre cómo está su clóset y la idea de la depuración.
- reason: 1 o 2 frases.`;

/** Perfil y clóset: la parte estable, antes del punto de caché. */
export function formatDeclutterContext(profile: AiProfile, entries: ReadonlyArray<CatalogEntry>): string {
  return [
    formatProfile(profile),
    "",
    `CLÓSET ACTIVO (${entries.length} prendas; cada línea: id | categoría · tipo | nombre | formalidad | temporada | colores | estampado | corte | material | ocasiones | estilos | estado | uso | descripción)`,
    ...entries.map(formatCatalogLine),
  ].join("\n");
}

/** Las candidatas con sus motivos: cambian en cada revisión. */
export function formatDeclutterRequest(
  request: Pick<DeclutterRequest, "today">,
  candidates: ReadonlyArray<{ entry: CatalogEntry; signals: ReadonlyArray<string> }>,
): string {
  const name = (item: AiCatalogItem) => item.name.trim().replace(/\s+/g, " ").slice(0, 60);
  return [
    "CANDIDATAS A DEPURAR (según las reglas)",
    ...candidates.map(({ entry, signals }) => `- ${entry.alias} (${name(entry.item)}): ${signals.join("; ") || "sin motivo"}`),
    "",
    `Hoy es ${request.today}.`,
    "Decide qué hacer con cada candidata.",
  ].join("\n");
}
