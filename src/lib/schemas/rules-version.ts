/**
 * Versión de las reglas de moda con que se calcula una calificación (`lib/cabina/outfit-rules.ts` y
 * `garment-rules.ts`). Súbela cuando cambie cómo califican: los análisis del estilista hechos con otra versión
 * quedan como "de antes del cambio", ya no se muestran en las tarjetas y se pueden volver a pedir.
 *
 * 2 (dic 2026): colores con el círculo de los pintores, la formalidad pedida ya no baja la calificación, estampados
 * chicos (gorra, calzado) sin regla dura, "tus colores" como parte del puntaje y prendas calificadas mitad por qué
 * tan versátiles son y mitad por qué tan bien te quedan.
 */
export const RULES_VERSION = 2;
