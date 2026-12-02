import "server-only";

/**
 * Las reglas de moda de la app (capa 1, `lib/cabina/outfit-rules.ts`) contadas para el estilista.
 * Las comparten el análisis de outfits y el de prendas, para que califiquen con el mismo criterio.
 */
export const FASHION_RULES = `Reglas de moda de la app (capa 1):
- Formalidad: formal ↔ semi formal ↔ semi casual ↔ casual. Las prendas de formalidades vecinas se pueden mezclar; las opuestas no. En promedio, el outfit debe quedar a un nivel o menos de la formalidad pedida.
- Color: los neutros (negro, blanco, gris, caqui, beige, marrón, azul marino y la mezclilla) son la base. Máximo un color protagonista, o dos que armonicen: análogos (vecinos en el círculo cromático) o complementarios (opuestos). Una tríada se vale pero es arriesgada; dos colores que chocan restan; más de tres protagonistas es demasiado.
- Estampado: máximo una prenda con estampado protagonista (rayas, cuadros, floral, gráfico u otro); las demás lisas, de mezclilla o texturizadas.
- Temporada: en verano nada de abrigos; en invierno, capas y telas abrigadoras.
- Calzado: un outfit completo lleva calzado.
- Gustos: sus colores favoritos suman y los que evita restan.
- Reglas duras (La Cabina descarta el outfit que rompe una): mezclar formalidades opuestas, no corresponder a la formalidad pedida, más de un estampado protagonista y abrigo en verano.`;
