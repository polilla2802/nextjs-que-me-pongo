import { z } from "zod";
import {
  COLOR_FAMILIES,
  FORMALITIES,
  GARMENT_CATEGORIES,
  GARMENT_TYPE_KEYS,
  OCCASIONS,
  SEASONS,
  STYLES,
} from "./enums";

export const PATTERNS = ["liso", "rayas", "cuadros", "estampado", "grafico", "floral", "mezclilla", "texturizado", "otro"] as const;
export const GARMENT_FITS = ["ajustado", "regular", "holgado"] as const;
/** Desde dónde se tomó la foto: importa para el try-on (p. ej. una sudadera fotografiada de espalda). */
export const PHOTO_VIEWS = ["frente", "espalda", "lateral", "doblada", "puesta"] as const;
export const PRINT_PLACEMENTS = ["ninguno", "frente", "espalda", "frente_y_espalda", "manga", "otro"] as const;

/**
 * Lo que Claude devuelve al analizar la foto de una prenda (salida estructurada).
 * Sin límites de longitud en el esquema: el servidor recorta después.
 */
export const garmentTagsSchema = z.object({
  isGarment: z.boolean().describe("true si la foto muestra UNA prenda o accesorio de vestir"),
  rejectionReason: z
    .string()
    .nullable()
    .describe("Si isGarment es false, explica en español por qué (p. ej. 'Hay varias prendas en la foto')"),
  type: z.enum(GARMENT_TYPE_KEYS).describe("Tipo de prenda"),
  category: z.enum(GARMENT_CATEGORIES).describe("Categoría que corresponde al tipo"),
  name: z.string().describe("Nombre corto en español de México, máximo 6 palabras"),
  colors: z
    .array(z.object({ name: z.string(), hex: z.string().describe("Color aproximado en formato #RRGGBB") }))
    .describe("Colores visibles de la prenda, del más dominante al menos dominante (máximo 4)"),
  colorFamilies: z.array(z.enum(COLOR_FAMILIES)).describe("Familias de color para filtros (máximo 3)"),
  pattern: z.enum(PATTERNS),
  formality: z.enum(FORMALITIES),
  seasons: z.array(z.enum(SEASONS)).describe("Temporadas; arreglo vacío si sirve todo el año"),
  occasions: z.array(z.enum(OCCASIONS)),
  styles: z.array(z.enum(STYLES)),
  material: z.string().nullable().describe("Material probable en español, o null si no se distingue"),
  fit: z.enum(GARMENT_FITS).nullable(),
  photoView: z.enum(PHOTO_VIEWS),
  printPlacement: z.enum(PRINT_PLACEMENTS),
  description: z.string().describe("Una o dos frases en español: cómo es y cómo se usa"),
});
export type GarmentTags = z.infer<typeof garmentTagsSchema>;
