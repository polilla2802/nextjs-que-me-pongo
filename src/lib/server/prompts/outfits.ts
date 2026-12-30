import "server-only";
import { addDays } from "@/lib/dates";
import type { AiCatalogItem, AiProfile, AiWeather, OutfitsRequest } from "@/lib/schemas/api";
import {
  BODY_SHAPE_INFO,
  BUILD_LABELS,
  CLOTHING_LINE_LABELS,
  COLOR_FAMILY_INFO,
  FIT_PREFERENCE_LABELS,
  FORMALITY_LABELS,
  GARMENT_TYPE_NAMES,
  OCCASION_LABELS,
  SEASON_LABELS,
  SKIN_TONE_INFO,
  STYLE_LABELS,
  UNDERTONE_INFO,
  type GarmentCategory,
} from "@/lib/schemas/enums";
import { formatCondition } from "@/lib/schemas/condition";
import { GARMENT_FIT_LABELS, PATTERN_LABELS, PRINT_PLACEMENT_LABELS } from "@/lib/schemas/garment";
import { describeOccasionRules } from "@/lib/cabina/outfit-rules";
import { describeWeatherCode, rainChanceOf } from "@/lib/weather";

/** Sonnet propone más de los que se muestran; las reglas de `lib/cabina/outfit-rules.ts` eligen los 3 mejores. */
export const CANDIDATE_OUTFITS = 5;

/** Prenda del catálogo con su id corto para el prompt ("p7"). */
export type CatalogEntry = { alias: string; item: AiCatalogItem; category: GarmentCategory };

/** Prompt de sistema estable (se cachea): el estilista de La Cabina. */
export const OUTFITS_SYSTEM = `Eres el estilista de "¿Qué me pongo?", una app mexicana con una cabina que viste a la persona con SU PROPIA ropa. Recibes su perfil, su clóset (un catálogo con ids cortos como p7) y una petición, y armas outfits completos usando solo prendas de ese catálogo.

Cómo armar cada outfit:
- Usa solo ids que existan en el catálogo. Nunca inventes prendas ni ids.
- La base es top + bottom, o una onepiece (vestido u overol) sin top ni bottom.
- Cada prenda va en el lugar de su categoría (la primera palabra de cada línea del catálogo): top, bottom, onepiece, outerwear, footwear, headwear o accessory.
- footwear: incluye calzado siempre que el clóset tenga uno que funcione (si lo tiene, un outfit sin calzado se descarta).
- outerwear: inclúyela en invierno, cuando la formalidad la pide (saco en formal) o cuando suma al look; en verano casi nunca.
- Guayabera: va por fuera y sola, sin saco ni corbata (en clima cálido hace las veces del saco). Va con chino, pantalón de vestir o de lino, o jeans oscuros en lo casual, y con mocasines, zapatos o tenis limpios.
- headwear y accesorios: opcionales, solo si suman y van con la formalidad (nada de gorras en un look formal). Máximo 3 accesorios.

Formalidad pedida (respétala):
- formal: traje o saco, camisa de vestir, pantalón de vestir, zapatos de vestir; en clima cálido, una guayabera de gala en lugar del saco.
- semi_formal: blazer opcional, camisa o guayabera de manga larga, chino o pantalón de vestir, mocasines o zapatos.
- semi_casual: polo, camisa casual, suéter fino, jeans oscuros, tenis limpios o de piel.
- casual: playeras, sudaderas, jeans, shorts, joggers, tenis.
Lo mejor es que todo el outfit quede en el nivel pedido. Puedes mezclar con la formalidad vecina (una camisa formal en un look semi formal), nunca con la opuesta (nada de pants en un look formal). El nivel no da puntos: un casual bien combinado califica tan alto como un formal.

Color y estampado (se revisan en código con el círculo cromático de los pintores: más de una prenda principal estampada descarta el outfit, y los colores que no armonizan le bajan la calificación):
- Neutros (negro, blanco, gris, caqui, beige, marrón, azul marino y la mezclilla) como base.
- Un color protagonista, o dos que armonicen: tono sobre tono (rojo con vino o rosa), análogos (vecinos, como azul y morado o amarillo y verde) o complementarios (opuestos, como azul y naranja o amarillo y morado). Una tríada (rojo, amarillo y azul) es arriesgada; tres colores protagonistas restan y más de tres es demasiado.
- Máximo una prenda principal (arriba, abajo, una pieza o capa) con estampado protagonista (rayas, cuadros, floral, gráfico); el resto lisas o texturizadas. Una gorra o un calzado estampado se vale como detalle, mejor si la ropa es lisa.

Temporada: en invierno, capas y telas abrigadoras; en verano, prendas ligeras y nada de abrigos. Las prendas sin temporada sirven todo el año.

Clima: si la petición trae el clima, viste para ese día. Con lluvia probable, calzado cerrado y una chamarra o capa que aguante el agua (nada de gamuza ni sandalias). Con frío, o con mucha diferencia entre la mañana y la tarde, capas que se puedan quitar. Con calor, telas ligeras y frescas. Con sol fuerte, una gorra o lentes si van con el look. Si el clima influyó en el outfit, dilo en la explicación.

Ocasión (se revisa en código; las prendas que no van ya no vienen en el catálogo): ${describeOccasionRules()}. Prefiere las prendas etiquetadas para la ocasión pedida.

Para que se vea lo mejor posible (también se califica en código):
- Un punto de interés: un color protagonista, un estampado o contraste entre claros y oscuros. Evita que todo quede en tonos parecidos, salvo en looks formales o de trabajo.
- Estado: en una ocasión arreglada o un look formal, evita las prendas en estado viejo.
- Proporción: equilibra los cortes (holgado arriba con ajustado abajo, o al revés), salvo que a la persona le guste todo holgado.

Personaliza con el perfil:
- Colores: prefiere sus colores favoritos, evita los que no le gustan y, cerca de la cara (arriba, capa o gorra), usa los que favorecen su tono de piel y subtono. Todo eso también suma o resta en la calificación.
- Cuerpo: elige cortes que favorezcan su complexión y forma de cuerpo, y respeta cómo le gusta que le quede la ropa.
- Estilo: acércate a sus estilos sin repetir siempre la misma fórmula.

Variedad y rotación:
- Los outfits deben ser distintos entre sí; no repitas la misma prenda de arriba en todos si hay alternativas.
- Prefiere prendas que no ha usado en un tiempo o nunca, y de vez en cuando sus favoritas.
- Las prendas con candado van en TODOS los outfits. Las prendas marcadas para no usar no se usan.
- No repitas ninguno de los outfits que ya vio.

Si el clóset no alcanza para todos los outfits pedidos, arma los que puedas (aunque sea uno) y explica en note qué faltó. En missingPieces sugiere hasta 3 prendas concretas que le harían falta para esta petición; déjalo vacío si no falta nada.

Textos, en español de México y tuteando:
- title: nombre corto con gracia, máximo 5 palabras.
- explanation: 2 o 3 frases sobre por qué funciona para la ocasión, su cuerpo y sus colores. Menciona las prendas por su nombre, nunca por su id.
- tips: de 1 a 3 consejos cortos y prácticos (fajar la camisa, pero nunca la guayabera; doblar las mangas; qué accesorio sumar…).`;

function list(values: ReadonlyArray<string>, empty = "—"): string {
  return values.length ? values.join(", ") : empty;
}

export function formatProfile(profile: AiProfile): string {
  const lines = ["PERFIL"];
  if (profile.clothingLine) lines.push(`- Compra ropa de: ${CLOTHING_LINE_LABELS[profile.clothingLine].toLowerCase()}`);
  if (profile.age) lines.push(`- Edad: ${profile.age} años`);
  if (profile.heightCm || profile.weightKg) {
    lines.push(`- Estatura y peso: ${[profile.heightCm && `${profile.heightCm} cm`, profile.weightKg && `${profile.weightKg} kg`].filter(Boolean).join(", ")}`);
  }
  if (profile.build) lines.push(`- Complexión: ${BUILD_LABELS[profile.build].toLowerCase()}`);
  if (profile.bodyShape) {
    const shape = BODY_SHAPE_INFO[profile.bodyShape];
    lines.push(`- Forma de cuerpo: ${shape.label.toLowerCase()} (${shape.hint.toLowerCase()})`);
  }
  if (profile.skinTone) {
    lines.push(
      `- Piel: ${SKIN_TONE_INFO[profile.skinTone].label.toLowerCase()}${profile.undertone ? `, subtono ${UNDERTONE_INFO[profile.undertone].label.toLowerCase()}` : ""}`,
    );
  }
  if (profile.fitPreference) lines.push(`- Le gusta que la ropa le quede: ${FIT_PREFERENCE_LABELS[profile.fitPreference].toLowerCase()}`);
  lines.push(`- Estilos: ${list(profile.styles.map((style) => STYLE_LABELS[style].toLowerCase()))}`);
  lines.push(`- Colores favoritos: ${list(profile.favoriteColors.map((color) => COLOR_FAMILY_INFO[color].label.toLowerCase()))}`);
  lines.push(`- Colores que evita: ${list(profile.avoidColors.map((color) => COLOR_FAMILY_INFO[color].label.toLowerCase()), "ninguno")}`);
  if (profile.notes?.trim()) lines.push(`- Notas de la persona: ${profile.notes.trim().replace(/\s+/g, " ")}`);
  return lines.join("\n");
}

function clip(text: string, max: number): string {
  const clean = text.trim().replace(/\s+/g, " ");
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/** Una línea por prenda: compacta para gastar pocos tokens y estable para la caché. */
export function formatCatalogLine({ alias, item, category }: CatalogEntry): string {
  const usage = [
    item.favorite ? "favorita" : null,
    item.timesWorn === 0 ? "nunca usada" : `usada ${item.timesWorn} ${item.timesWorn === 1 ? "vez" : "veces"}`,
    item.lastWorn ? `última vez ${item.lastWorn}` : null,
  ]
    .filter(Boolean)
    .join(", ");
  const print = item.pattern === "liso" || item.printPlacement === "ninguno" ? PATTERN_LABELS[item.pattern].toLowerCase() : `${PATTERN_LABELS[item.pattern].toLowerCase()} ${PRINT_PLACEMENT_LABELS[item.printPlacement].toLowerCase()}`;
  return [
    alias,
    `${category} · ${GARMENT_TYPE_NAMES[item.type].toLowerCase()}`,
    clip(item.name, 60),
    FORMALITY_LABELS[item.formality].toLowerCase(),
    item.seasons.length ? item.seasons.map((season) => SEASON_LABELS[season].toLowerCase()).join(" y ") : "todo el año",
    list((item.colors.length ? item.colors : item.colorFamilies.map((color) => COLOR_FAMILY_INFO[color].label)).map((color) => color.toLowerCase())),
    print,
    item.fit ? GARMENT_FIT_LABELS[item.fit].toLowerCase() : null,
    item.material ? clip(item.material, 30).toLowerCase() : null,
    item.occasions.length ? `para ${item.occasions.map((occasion) => OCCASION_LABELS[occasion].toLowerCase()).join(", ")}` : null,
    item.styles.length ? item.styles.map((style) => STYLE_LABELS[style].toLowerCase()).join(", ") : null,
    formatCondition(item) ? `estado ${formatCondition(item)!.toLowerCase()}` : null,
    usage,
    item.description ? clip(item.description, 120) : null,
  ]
    .filter(Boolean)
    .join(" | ");
}

/** Perfil + clóset: la parte estable del mensaje (va antes del punto de caché). */
export function formatProfileAndCatalog(profile: AiProfile, entries: ReadonlyArray<CatalogEntry>): string {
  return [
    formatProfile(profile),
    "",
    `CLÓSET (${entries.length} prendas; cada línea: id | categoría · tipo | nombre | formalidad | temporada | colores | estampado | corte | material | ocasiones | estilos | estado | uso | descripción)`,
    ...entries.map(formatCatalogLine),
  ].join("\n");
}

/** El clima en una línea: solo números y el estado del cielo (la ciudad nunca sale del navegador). */
export function formatWeather(weather: AiWeather, today: string): string {
  const when = weather.date === today ? "hoy" : weather.date === addDays(today, 1) ? "mañana" : `el ${weather.date}`;
  const rain = rainChanceOf(weather);
  const parts = [
    describeWeatherCode(weather.code).label.toLowerCase(),
    `de ${Math.round(weather.tempMinC)} a ${Math.round(weather.tempMaxC)} °C (sensación térmica de ${Math.round(weather.feelsMinC)} a ${Math.round(weather.feelsMaxC)} °C)`,
    `${rain}% de probabilidad de lluvia${weather.rainMm > 0 ? ` (${weather.rainMm} mm)` : ""}`,
    `viento hasta ${Math.round(weather.windKmh)} km/h`,
    weather.uvIndex != null ? `índice UV ${Math.round(weather.uvIndex)}` : null,
  ].filter(Boolean);
  return `- Clima para ${when} (${weather.date}): ${parts.join("; ")}`;
}

/** La petición de esta vez: va después del punto de caché porque cambia en cada generación. */
export function formatRequest(
  request: Pick<OutfitsRequest, "formality" | "season" | "occasion" | "notes" | "today"> & { weather?: AiWeather | null },
  extras: { locked: CatalogEntry[]; avoid: CatalogEntry[]; previous: string[][] },
): string {
  const lines = [
    "PETICIÓN",
    `- Formalidad: ${request.formality} (${FORMALITY_LABELS[request.formality]})`,
    `- Temporada: ${request.season ? SEASON_LABELS[request.season].toLowerCase() : "sin preferencia (usa lo que vaya con la formalidad)"}`,
    `- Ocasión: ${request.occasion ? OCCASION_LABELS[request.occasion].toLowerCase() : "sin especificar"}`,
    `- Notas: ${request.notes.trim() ? request.notes.trim().replace(/\s+/g, " ") : "ninguna"}`,
    `- Hoy es ${request.today}`,
  ];
  if (request.weather) lines.push(formatWeather(request.weather, request.today));
  if (extras.locked.length) {
    lines.push(`- Con candado (van en todos los outfits): ${extras.locked.map((entry) => `${entry.alias} (${clip(entry.item.name, 40)})`).join(", ")}`);
  }
  if (extras.avoid.length) lines.push(`- No usar: ${extras.avoid.map((entry) => entry.alias).join(", ")}`);
  if (extras.previous.length) {
    lines.push(`- Outfits que ya vio (no los repitas): ${extras.previous.map((aliases) => `[${aliases.join(", ")}]`).join("; ")}`);
  }
  lines.push("", `Arma ${CANDIDATE_OUTFITS} outfits distintos.`);
  return lines.join("\n");
}
