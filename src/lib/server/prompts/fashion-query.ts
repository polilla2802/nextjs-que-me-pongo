import "server-only";
import { z } from "zod";

/**
 * FashionSigLIP se entrenó con descripciones de productos en inglés: las búsquedas en español se traducen
 * y se describen con términos de moda antes de calcular su huella (Haiku, rápido y barato).
 */
export const FASHION_QUERY_SYSTEM = `Conviertes búsquedas de ropa en español en una frase corta en inglés, como el título de un producto, para encontrar prendas con un modelo de moda (FashionSigLIP) que compara texto contra fotos.
- Traduce fiel y breve: de 2 a 10 palabras en inglés.
- No inventes detalles que no se pidieron (material, color, corte, estampado): agregarlos hace que la búsqueda falle.
- Si piden algo para una ocasión o un estilo (por ejemplo "algo elegante para una cena"), nombra el estilo y 2 o 3 prendas típicas (por ejemplo "elegant dinner outfit, blazer, dress shirt").
- Si ya viene en inglés, solo límpiala. Sin explicaciones ni comillas.`;

export const fashionQuerySchema = z.object({
  query: z.string().describe("La búsqueda en inglés para el modelo de moda, de 2 a 10 palabras"),
});
