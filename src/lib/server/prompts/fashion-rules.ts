import "server-only";
import { describeOccasionRules, SCORE_ADJUSTMENTS } from "@/lib/cabina/outfit-rules";

/** Puntos sobre 10 de un ajuste (0.15 → "1.5"). */
const pts = (value: number) => String(Math.round(value * 100) / 10);

/**
 * Las reglas de moda de la app (capa 1, `lib/cabina/outfit-rules.ts`) contadas para el estilista.
 * Las comparten el análisis de outfits y el de prendas, para que califiquen con el mismo criterio.
 */
export const FASHION_RULES = `Reglas de moda de la app (capa 1). La meta: que la persona se vea lo mejor posible para la ocasión con la ropa que ya tiene. La calificación mide qué tan bien se ve, no qué tan formal es: un outfit casual bien combinado puede sacar 10.
- Formalidad: formal ↔ semi formal ↔ semi casual ↔ casual. El nivel no suma ni resta; cuenta que las prendas vayan parejas: todas del mismo nivel es lo mejor, mezclar niveles vecinos se vale y casi no resta, y mezclar opuestos no se vale. En promedio, el outfit debe quedar a un nivel o menos de la formalidad pedida; entre opciones parecidas, La Cabina prefiere la que va justo.
- Ocasión: ${describeOccasionRules()}. Las prendas etiquetadas para la ocasión suman más que las pensadas para otras, y una prenda que no luce para la ocasión resta ${pts(SCORE_ADJUSTMENTS.discouraged)} punto.
- Color, con el círculo cromático de los pintores (rojo, amarillo y azul de primarios; el que se usa en moda): los neutros (negro, blanco, gris, caqui, beige, marrón, azul marino y la mezclilla) son la base. Lo ideal es un color protagonista, o dos que armonicen: tono sobre tono (rojo, vino y rosa son tonos del mismo color), análogos (vecinos: rojo y naranja, amarillo y verde, verde y azul, azul y morado) o complementarios (opuestos: rojo y verde, amarillo y morado, azul y naranja). Una tríada (rojo, amarillo y azul; naranja, verde y morado) se vale pero es arriesgada; tres protagonistas restan y más de tres es demasiado. Una prenda multicolor pide lo demás neutro.
- Punto de interés: un color protagonista, un estampado o un buen contraste entre claros y oscuros. Todo en tonos parecidos se ve plano, salvo en looks formales o de trabajo, donde lo tonal es elegante. Una fiesta pide una prenda llamativa.
- Estampado: máximo una prenda principal (arriba, abajo, una pieza o capa) con estampado protagonista (rayas, cuadros, floral, gráfico u otro); las demás lisas, de mezclilla o texturizadas. Una gorra o un calzado estampado se vale como detalle; si se suma a otro estampado compite un poco y resta ${pts(SCORE_ADJUSTMENTS.busyPrint)}.
- Estado: lo marca la persona como nueva, usada o vieja y, si quiere, con una calificación del 1 al 10 (si la tiene, esa manda: nueva equivale a 10, usada a 8 y vieja a 4). Cuanto más gastada, más resta. Gastada es 4 o menos (o vieja): en una ocasión arreglada (cita, trabajo, cena, fiesta) o un look formal o semi formal resta ${pts(SCORE_ADJUSTMENTS.wornOut)} puntos más; con detalles (5 o 6) resta ${pts(SCORE_ADJUSTMENTS.flawed)} más.
- Proporción: equilibrar los cortes (holgado arriba con ajustado abajo, o al revés). Holgado arriba y abajo pierde la silueta, salvo que a la persona le guste así.
- Guayabera: se usa por fuera, nunca fajada, y sola: sin saco ni corbata (en clima cálido hace las veces del saco). Según la tela y la manga va de semi casual (manga corta) a formal (de gala: lino fino y manga larga).
- Temporada y clima: en verano nada de abrigos; en invierno, capas y telas abrigadoras. Con lluvia, nada de sandalias ni gamuza; con calor, nada de abrigos, suéteres ni gorros; con frío, nada de shorts ni sandalias, y una capa.
- Calzado: un outfit completo lleva calzado; sin calzado se ve incompleto.
- Sus colores: llevar alguno de sus colores favoritos suma y, cerca de la cara (arriba, una pieza, una capa o la gorra), un color que favorece su subtono también (negro, blanco y mezclilla van con los dos subtonos); cada prenda en un color que evita resta ${pts(SCORE_ADJUSTMENTS.avoided)}.
- Reglas duras (La Cabina descarta el outfit que rompe una): mezclar formalidades opuestas, no corresponder a la formalidad pedida, más de una prenda principal estampada, abrigo en verano, una prenda que no va con la ocasión y, en La Cabina, no llevar calzado cuando hay uno que va.`;
