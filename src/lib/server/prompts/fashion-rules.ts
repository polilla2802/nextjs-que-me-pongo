import "server-only";
import { describeOccasionRules } from "@/lib/cabina/outfit-rules";

/**
 * Las reglas de moda de la app (capa 1, `lib/cabina/outfit-rules.ts`) contadas para el estilista.
 * Las comparten el análisis de outfits y el de prendas, para que califiquen con el mismo criterio.
 */
export const FASHION_RULES = `Reglas de moda de la app (capa 1). La meta: que la persona se vea lo mejor posible para la ocasión con la ropa que ya tiene.
- Formalidad: formal ↔ semi formal ↔ semi casual ↔ casual. Las prendas de formalidades vecinas se pueden mezclar; las opuestas no. En promedio, el outfit debe quedar a un nivel o menos de la formalidad pedida.
- Ocasión: ${describeOccasionRules()}. Las prendas etiquetadas para la ocasión suman más que las pensadas para otras, y una prenda que no luce para la ocasión resta 1 punto.
- Color: los neutros (negro, blanco, gris, caqui, beige, marrón, azul marino y la mezclilla) son la base. Máximo un color protagonista, o dos que armonicen: análogos (vecinos en el círculo cromático) o complementarios (opuestos). Una tríada se vale pero es arriesgada; dos colores que chocan restan mucho; más de tres protagonistas es demasiado.
- Punto de interés: un color protagonista, un estampado o un buen contraste entre claros y oscuros. Todo en tonos parecidos se ve plano, salvo en looks formales o de trabajo, donde lo tonal es elegante. Una fiesta pide una prenda llamativa.
- Estampado: máximo una prenda con estampado protagonista (rayas, cuadros, floral, gráfico u otro); las demás lisas, de mezclilla o texturizadas.
- Estado: lo marca la persona como nueva, usada o vieja y, si quiere, con una calificación del 1 al 10 (si la tiene, esa manda: nueva equivale a 10, usada a 8 y vieja a 4). Cuanto más gastada, más resta. Gastada es 4 o menos (o vieja): en una ocasión arreglada (cita, trabajo, cena, fiesta) o un look formal o semi formal resta 2 puntos más; con detalles (5 o 6) resta 0.8 más.
- Proporción: equilibrar los cortes (holgado arriba con ajustado abajo, o al revés). Holgado arriba y abajo pierde la silueta, salvo que a la persona le guste así.
- Temporada y clima: en verano nada de abrigos; en invierno, capas y telas abrigadoras. Con lluvia, nada de sandalias ni gamuza; con calor, nada de abrigos, suéteres ni gorros; con frío, nada de shorts ni sandalias, y una capa.
- Calzado: un outfit completo lleva calzado; sin calzado se ve incompleto.
- Gustos: sus colores favoritos suman, los que evita restan mucho, y un color que favorece su subtono cerca de la cara suma un poco.
- Reglas duras (La Cabina descarta el outfit que rompe una): mezclar formalidades opuestas, no corresponder a la formalidad pedida, más de un estampado protagonista, abrigo en verano y una prenda que no va con la ocasión.`;
