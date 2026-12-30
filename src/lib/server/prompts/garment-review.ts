import "server-only";
import { describeColors } from "@/lib/cabina/analysis";
import type { GarmentCheck } from "@/lib/cabina/garment-rules";
import { analyzeColors } from "@/lib/cabina/outfit-rules";
import { FIT_PREFERENCE_LABELS, GARMENT_CATEGORY_LABELS, GARMENT_CONDITION_INFO, STYLE_LABELS, UNDERTONE_INFO } from "@/lib/schemas/enums";
import { formatCondition } from "@/lib/schemas/condition";
import { GARMENT_FIT_LABELS } from "@/lib/schemas/garment";
import { FASHION_RULES } from "./fashion-rules";
import { formatCatalogLine, type CatalogEntry } from "./outfits";

/** Prompt de sistema estable (se cachea): el estilista que analiza una prenda del clóset con las reglas de moda. */
export const GARMENT_REVIEW_SYSTEM = `Eres el estilista de "¿Qué me pongo?", una app mexicana con una cabina que viste a la persona con SU PROPIA ropa. Analizas UNA prenda de su clóset: qué tan buena es para ella, por qué le favorece (o no) y cómo sacarle provecho, como un asesor de moda honesto, concreto y amable.

Recibes su perfil, su clóset (un catálogo con ids cortos como p7), la prenda a analizar y la evaluación de las reglas de moda de la app, ya calculada en código.

${FASHION_RULES}

Cómo calificar la prenda (de 0 a 10, con un decimal):
- Parte de la calificación de las reglas. Sale en dos mitades de 5 puntos: qué tan VERSÁTIL es (con cuántas prendas de su clóset arma un outfit según las reglas, si sirve todo el año y qué tan fácil se combinan su color y su estampado) y qué tan bien LE QUEDA (sus colores favoritos y, si va cerca de la cara, su subtono; el corte frente a cómo le gusta que le quede; sus estilos, y su estado: nueva, usada o vieja y, si la tiene, su calificación del 1 al 10, que marca la persona). Un básico versátil y una prenda con personalidad que le favorece pueden calificar igual de alto.
- Ajústala con lo que las reglas no ven: si el corte y el color le favorecen a su cuerpo y a su tono de piel, y la calidad que se intuye del material.
- Tu calificación tiene que quedar dentro del rango permitido que trae la evaluación.
- Si está vieja o desgastada, tómalo en cuenta para las ocasiones y los consejos.

Textos, en español de México, tuteando y mencionando las prendas por su nombre (nunca por su id):
- verdict: de 2 a 4 palabras.
- description: 2 o 3 frases que describan la prenda: tipo, color, corte, material, estilo y estado.
- whyItWorks: de 2 a 4 razones concretas de por qué le queda o le favorece según su perfil (cuerpo, tono de piel, estilos, colores que le gustan). Si algo no le favorece, dilo con tacto.
- features: de 3 a 5 características cortas (color, corte, material, estilo, versatilidad, nivel de formalidad).
- occasions: las ocasiones de la lista para las que sí funciona.
- useCases: de 2 a 4 situaciones concretas en las que conviene usarla (por ejemplo, "comida del domingo con la familia").
- combos: de 1 a 3 outfits completos que incluyan esta prenda, armados SOLO con prendas de su clóset. En pieces van los ids cortos de las OTRAS prendas (no repitas la prenda analizada). Contando esta prenda, cada outfit lleva base completa (top + bottom, o una onepiece), calzado si hay uno que funcione, cada prenda en un lugar distinto y cumple las reglas duras. Prefiere las prendas que las reglas marcan como compatibles y no uses las que la evaluación marca en la lavandería. title: nombre corto con gracia; reason: una frase de por qué funciona.
- tips: de 1 a 3 recomendaciones para sacarle más provecho o mejorarla: cómo llevarla, cuidados si está usada o vieja, o qué prenda le convendría comprar para combinarla si su clóset no alcanza.`;

/** La prenda y la evaluación de las reglas: va después del punto de caché (cambia en cada análisis). */
export function formatGarmentReviewRequest(
  target: CatalogEntry,
  check: GarmentCheck,
  byId: ReadonlyMap<string, CatalogEntry>,
  rules: { grade: number; range: { min: number; max: number } },
  today: string,
  /** Ids de las prendas en la lavandería: cuentan para la calificación, pero no van en los outfits. */
  unavailable: ReadonlySet<string> = new Set(),
): string {
  const decimal = (value: number) => String(Math.round(value * 10) / 10);
  const aliases = (ids: ReadonlyArray<string>) =>
    ids
      .map((id) => byId.get(id)?.alias)
      .filter(Boolean)
      .join(", ");
  const partnerLines = check.partners.map((group) => {
    const ready = group.ids.filter((id) => !unavailable.has(id));
    const washing = group.ids.filter((id) => unavailable.has(id));
    const label = `${GARMENT_CATEGORY_LABELS[group.category]}${group.base ? " (completan el outfit)" : ""}`;
    return `  - ${label}: ${ready.length ? aliases(ready) : "ninguna"}${washing.length ? ` (más ${aliases(washing)}, en la lavandería)` : ""}`;
  });
  const laundry = [...unavailable].filter((id) => byId.has(id));
  const colors = describeColors(analyzeColors([target]));
  const condition = check.condition ? GARMENT_CONDITION_INFO[check.condition] : null;
  const conditionText = formatCondition(target.item)?.toLowerCase() ?? "sin registrar";
  const part = (key: keyof GarmentCheck["parts"]) => {
    const value = check.parts[key];
    return value == null ? "no aplica" : `${decimal(value)} de ${decimal(check.maxPoints[key])}`;
  };
  const tone = check.undertone ? UNDERTONE_INFO[check.undertone].label.toLowerCase() : null;
  const colorNotes = [
    check.favorite ? "es de sus colores favoritos" : null,
    check.flattering === true ? `cerca de la cara favorece su subtono ${tone}` : null,
    check.flattering === false ? `no es de los colores que mejor le van a su subtono ${tone}` : null,
    check.avoided ? `tiene un color que evita (resta ${decimal(check.adjustments.avoided)} aparte)` : null,
  ].filter(Boolean);
  const fitText =
    check.fitMatch == null
      ? "sin dato del corte o de cómo le gusta"
      : `es ${GARMENT_FIT_LABELS[check.garmentFit!].toLowerCase()} y le gusta ${FIT_PREFERENCE_LABELS[check.fitPreference!].toLowerCase()}`;
  const styleText =
    check.styleMatch == null
      ? "sin estilos en la ficha o en su perfil"
      : check.styleMatch
        ? `comparte ${check.sharedStyles.map((style) => STYLE_LABELS[style].toLowerCase()).join(", ")}`
        : "no es de sus estilos";
  return [
    "PRENDA A ANALIZAR",
    formatCatalogLine(target),
    `- Estado: ${conditionText}${condition ? ` (${condition.hint.toLowerCase()})` : ""}${target.item.conditionScore != null ? "; la calificación del 1 al 10 la puso la persona y manda sobre el estado general" : ""}`,
    "",
    "EVALUACIÓN DE LAS REGLAS (calculada en código)",
    `- Calificación de las reglas: ${decimal(rules.grade)} de 10 (versátil ${decimal(check.versatility)} de 5 + le queda ${decimal(check.flatters)} de 5${check.adjustments.avoided + check.adjustments.wornOut > 0 ? `, menos ${decimal(check.adjustments.avoided + check.adjustments.wornOut)} de ajustes` : ""})`,
    "- Versátil:",
    `  - Combina según las reglas con (${part("combos")}):`,
    ...partnerLines.map((line) => `  ${line}`),
    `  - Temporada: ${check.allYear ? "todo el año" : "de una sola temporada"} (${part("season")})`,
    `  - Fácil de combinar: ${colors} Estampado ${check.quietPattern ? "que no compite (liso, mezclilla o texturizado)" : "protagonista: va mejor con prendas lisas"} (${part("easy")})`,
    "- Le queda:",
    `  - Sus colores: ${colorNotes.length ? colorNotes.join("; ") : check.parts.colors == null ? "sin colores favoritos ni subtono en su perfil" : "no es de sus colores favoritos"} (${part("colors")})`,
    `  - Corte: ${fitText} (${part("fit")})`,
    `  - Estilo: ${styleText} (${part("style")})`,
    `  - Estado: ${check.conditionScore != null ? `${check.conditionScore} de 10` : "sin registrar"}${check.wornOut ? `; gastada, resta ${decimal(check.adjustments.wornOut)} aparte` : ""} (${part("condition")})`,
    ...(laundry.length ? [`- En la lavandería (no las uses en los outfits que propongas): ${aliases(laundry)}`] : []),
    `- Rango permitido para tu calificación: de ${decimal(rules.range.min)} a ${decimal(rules.range.max)}`,
    `- Hoy es ${today}`,
    "",
    "Analiza esta prenda.",
  ].join("\n");
}
