import { z } from "zod";
import { DATE_KEY_PATTERN } from "@/lib/dates";
import { timestampToDate } from "./common";
import {
  COLOR_FAMILIES,
  FORMALITIES,
  GARMENT_CATEGORIES,
  GARMENT_CONDITIONS,
  GARMENT_TYPE_KEYS,
  GARMENT_TYPES,
  LETTER_SIZES,
  OCCASIONS,
  SEASONS,
  STYLES,
  type ColorFamily,
  type Formality,
  type GarmentCategory,
  type GarmentCondition,
  type GarmentType,
  type Occasion,
  type Season,
  type Style,
} from "./enums";
import { CONDITION_SCORE_MAX, CONDITION_SCORE_MIN } from "./condition";
import { storedGarmentReviewSchema, type GarmentReview } from "./garment-review";
import type { Profile } from "./profile";

export const PATTERNS = ["liso", "rayas", "cuadros", "estampado", "grafico", "floral", "mezclilla", "texturizado", "otro"] as const;
export type Pattern = (typeof PATTERNS)[number];
export const PATTERN_LABELS: Readonly<Record<Pattern, string>> = {
  liso: "Liso",
  rayas: "Rayas",
  cuadros: "Cuadros",
  estampado: "Estampado",
  grafico: "Gráfico o logo",
  floral: "Floral",
  mezclilla: "Mezclilla",
  texturizado: "Texturizado",
  otro: "Otro",
};

export const GARMENT_FITS = ["ajustado", "regular", "holgado"] as const;
export type GarmentFit = (typeof GARMENT_FITS)[number];
export const GARMENT_FIT_LABELS: Readonly<Record<GarmentFit, string>> = {
  ajustado: "Ajustado",
  regular: "Regular",
  holgado: "Holgado",
};

/** Desde dónde se tomó cada foto: importa para el try-on (p. ej. una sudadera fotografiada de espalda). */
export const PHOTO_VIEWS = ["frente", "espalda", "lateral", "detalle", "doblada", "puesta"] as const;
export type PhotoView = (typeof PHOTO_VIEWS)[number];
export const PHOTO_VIEW_LABELS: Readonly<Record<PhotoView, string>> = {
  frente: "Frente",
  espalda: "Espalda",
  lateral: "Lado",
  detalle: "Detalle",
  doblada: "Doblada",
  puesta: "Puesta",
};

/** A dónde va una prenda que sale del clóset en la depuración. */
export const RETIRE_DESTINATIONS = ["donar", "regalar", "vender", "reciclar"] as const;
export type RetireDestination = (typeof RETIRE_DESTINATIONS)[number];
export const RETIRE_DESTINATION_INFO: Readonly<Record<RetireDestination, { label: string; done: string; hint: string }>> = {
  donar: { label: "Donar", done: "Para donar", hint: "En buen estado, para alguien que la necesite" },
  regalar: { label: "Regalar", done: "Para regalar", hint: "A alguien que conozcas y le quede" },
  vender: { label: "Vender", done: "Para vender", hint: "Casi nueva o de marca: recupera algo" },
  reciclar: { label: "Reciclar", done: "Para reciclar", hint: "Muy gastada: a reciclaje textil o trapo" },
};

/** Una prenda depurada: a dónde va y desde qué día (AAAA-MM-DD). Se puede deshacer. */
export type GarmentRetirement = { destination: RetireDestination; date: string };

/**
 * Fotos por prenda (galería, como en la tienda). La IA que llena la ficha las ve todas (un estampado puede ir
 * atrás); La Cabina y el estilista solo usan la ficha de texto, y el try-on, la foto principal.
 */
export const MAX_GARMENT_PHOTOS = 6;

/** Vista sugerida para una foto nueva sin IA: primero el frente, luego la espalda, luego detalles. */
export function guessNextView(existing: ReadonlyArray<PhotoView>): PhotoView {
  if (!existing.includes("frente") && !existing.includes("puesta")) return "frente";
  if (!existing.includes("espalda")) return "espalda";
  return "detalle";
}

export const PRINT_PLACEMENTS = ["ninguno", "frente", "espalda", "frente_y_espalda", "manga", "otro"] as const;
export type PrintPlacement = (typeof PRINT_PLACEMENTS)[number];
export const PRINT_PLACEMENT_LABELS: Readonly<Record<PrintPlacement, string>> = {
  ninguno: "No tiene",
  frente: "Al frente",
  espalda: "En la espalda",
  frente_y_espalda: "Frente y espalda",
  manga: "En la manga",
  otro: "En otro lugar",
};

export const MAX_COLOR_FAMILIES = 3;
export const MAX_STYLES = 3;
const HEX = /^#[0-9A-F]{6}$/i;

/**
 * Lo que Claude devuelve al analizar las fotos de una prenda (salida estructurada).
 * Sin límites de longitud en el esquema: el servidor recorta después.
 */
export const garmentTagsSchema = z.object({
  isGarment: z.boolean().describe("true si las fotos muestran UNA prenda o accesorio de vestir"),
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
  photoViews: z
    .array(z.enum(PHOTO_VIEWS))
    .describe("Desde dónde se tomó cada foto, una por foto y en el orden en que llegaron"),
  printPlacement: z.enum(PRINT_PLACEMENTS),
  description: z.string().describe("Una o dos frases en español: cómo es y cómo se usa"),
});
export type GarmentTags = z.infer<typeof garmentTagsSchema>;

// ── Formulario de la prenda ─────────────────────────────────────────────────

export type GarmentColor = { name: string; hex: string };

/** Borrador que se edita en pantalla (los campos de texto vacíos se guardan como null). */
export type GarmentFormValues = {
  name: string;
  type: GarmentType | undefined;
  formality: Formality | undefined;
  seasons: Season[];
  colorFamilies: ColorFamily[];
  colors: GarmentColor[];
  pattern: Pattern;
  fit: GarmentFit | undefined;
  material: string;
  size: string;
  brand: string;
  priceMXN: number | undefined;
  occasions: Occasion[];
  styles: Style[];
  description: string;
  printPlacement: PrintPlacement;
  /** Estado de la prenda: lo elige la persona (la IA no lo llena). */
  condition: GarmentCondition | undefined;
  /** Calificación del estado del 1 al 10, a mano (opcional): si está, manda sobre `condition`. */
  conditionScore: number | undefined;
};

/** "m" → "M", "27 mx" → "27 MX"; sin comas para que no rompan los filtros de la URL. */
export function normalizeSize(raw: string): string | null {
  const clean = raw.trim().replace(/,/g, "/").replace(/\s+/g, " ");
  if (!clean) return null;
  return LETTER_SIZES.find((size) => size.toLowerCase() === clean.toLowerCase()) ?? clean.toUpperCase();
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .transform((value) => value || null);

/** Valida el formulario y lo convierte en los campos que se guardan en Firestore. */
export const garmentFormSchema = z.object({
  name: z.string().trim().min(1, "Ponle un nombre").max(60, "Máximo 60 caracteres"),
  type: z.enum(GARMENT_TYPE_KEYS, { error: "Elige el tipo de prenda" }),
  formality: z.enum(FORMALITIES, { error: "Elige qué tan formal es" }),
  seasons: z.array(z.enum(SEASONS)),
  colorFamilies: z
    .array(z.enum(COLOR_FAMILIES))
    .min(1, "Elige al menos un color")
    .max(MAX_COLOR_FAMILIES, `Elige máximo ${MAX_COLOR_FAMILIES} colores`),
  colors: z
    .array(z.object({ name: z.string().trim().max(30), hex: z.string().regex(HEX).transform((hex) => hex.toUpperCase()) }))
    .max(4),
  pattern: z.enum(PATTERNS),
  fit: z
    .enum(GARMENT_FITS)
    .optional()
    .transform((fit) => fit ?? null),
  material: optionalText(40),
  size: z.string().max(12, "Máximo 12 caracteres").transform(normalizeSize),
  brand: optionalText(40),
  priceMXN: z
    .number({ error: "Escribe un número" })
    .min(0, "Revisa el precio")
    .max(1_000_000, "Revisa el precio")
    .optional()
    .transform((price) => price ?? null),
  occasions: z.array(z.enum(OCCASIONS)),
  styles: z.array(z.enum(STYLES)).max(MAX_STYLES, `Elige máximo ${MAX_STYLES} estilos`),
  description: z.string().trim().max(280, "Máximo 280 caracteres"),
  printPlacement: z.enum(PRINT_PLACEMENTS),
  condition: z
    .enum(GARMENT_CONDITIONS)
    .optional()
    .transform((condition) => condition ?? null),
  conditionScore: z
    .number()
    .int("Elige un número entero")
    .min(CONDITION_SCORE_MIN, `Del ${CONDITION_SCORE_MIN} al ${CONDITION_SCORE_MAX}`)
    .max(CONDITION_SCORE_MAX, `Del ${CONDITION_SCORE_MIN} al ${CONDITION_SCORE_MAX}`)
    .optional()
    .transform((score) => score ?? null),
});
/** Campos editables tal como se guardan. */
export type GarmentFields = z.output<typeof garmentFormSchema>;

/** Talla sugerida según el perfil, para no escribirla en cada prenda. */
export function defaultSizeFor(category: GarmentCategory, sizes: Partial<Profile["sizes"]> | undefined): string {
  if (!sizes) return "";
  switch (category) {
    case "top":
    case "outerwear":
    case "onepiece":
      return sizes.top ?? "";
    case "bottom":
      return sizes.bottom ?? (sizes.waistIn ? String(sizes.waistIn) : "");
    case "footwear":
      return sizes.shoeMx ? `${sizes.shoeMx} MX` : "";
    default:
      return "";
  }
}

export function emptyFormValues(size = ""): GarmentFormValues {
  return {
    name: "",
    type: undefined,
    formality: undefined,
    seasons: [],
    colorFamilies: [],
    colors: [],
    pattern: "liso",
    fit: undefined,
    material: "",
    size,
    brand: "",
    priceMXN: undefined,
    occasions: [],
    styles: [],
    description: "",
    printPlacement: "ninguno",
    condition: undefined,
    conditionScore: undefined,
  };
}

export function formValuesFromTags(tags: GarmentTags, size = ""): GarmentFormValues {
  return {
    name: tags.name,
    type: tags.type,
    formality: tags.formality,
    seasons: tags.seasons,
    colorFamilies: tags.colorFamilies.slice(0, MAX_COLOR_FAMILIES),
    colors: tags.colors,
    pattern: tags.pattern,
    fit: tags.fit ?? undefined,
    material: tags.material ?? "",
    size,
    brand: "",
    priceMXN: undefined,
    occasions: tags.occasions,
    styles: tags.styles.slice(0, MAX_STYLES),
    description: tags.description,
    printPlacement: tags.printPlacement,
    // El estado lo marca la persona: la foto no dice si la prenda ya está gastada.
    condition: undefined,
    conditionScore: undefined,
  };
}

// ── Prenda guardada ─────────────────────────────────────────────────────────

/** Una foto de la galería de la prenda (JPEG principal + miniatura en Storage). */
export type GarmentPhoto = {
  id: string;
  path: string;
  url: string;
  thumbPath: string;
  thumbUrl: string;
  width: number;
  height: number;
  view: PhotoView;
};

export type Garment = GarmentFields & {
  id: string;
  category: GarmentCategory;
  /** Galería de 1 a 6 fotos; la primera es la portada. */
  photos: GarmentPhoto[];
  ai: { model: string } | null;
  favorite: boolean;
  archived: boolean;
  /** Días en que se usó (AAAA-MM-DD, hora local), ordenados y sin repetir. */
  wornDates: string[];
  createdAt: Date | null;
  updatedAt: Date | null;
  /** El último análisis del estilista (puede ser de antes de editarla: ver `garmentReviewMatches`). */
  analysis: GarmentReview | null;
  /**
   * Desde qué día está en la lavandería (AAAA-MM-DD); null si está limpia. Lo marca la persona: nada la manda
   * ni la saca sola. Mientras tanto, La Cabina y el estilista no la usan en sus outfits.
   */
  laundrySince: string | null;
  /**
   * Si salió del clóset en la depuración (donar, regalar, vender o reciclar). Una prenda depurada también está
   * archivada: no aparece en el clóset, La Cabina ni los outfits nuevos. null si sigue en el clóset.
   */
  retired: GarmentRetirement | null;
};

export function formValuesFromGarment(garment: Garment): GarmentFormValues {
  return {
    name: garment.name,
    type: garment.type,
    formality: garment.formality,
    seasons: garment.seasons,
    colorFamilies: garment.colorFamilies,
    colors: garment.colors,
    pattern: garment.pattern,
    fit: garment.fit ?? undefined,
    material: garment.material ?? "",
    size: garment.size ?? "",
    brand: garment.brand ?? "",
    priceMXN: garment.priceMXN ?? undefined,
    occasions: garment.occasions,
    styles: garment.styles,
    description: garment.description,
    printPlacement: garment.printPlacement,
    condition: garment.condition ?? undefined,
    conditionScore: garment.conditionScore ?? undefined,
  };
}

export function garmentCover(garment: Pick<Garment, "photos">): GarmentPhoto {
  return garment.photos[0];
}

/** Lista de valores conocidos: descarta los inválidos en vez de tirar la prenda completa. */
function knownValues<T extends string>(values: ReadonlyArray<T>) {
  return z
    .array(z.unknown())
    .catch([])
    .transform((list) => [...new Set(list.filter((item): item is T => values.includes(item as T)))]);
}

const legacyImageSchema = z.object({
  path: z.string(),
  url: z.string(),
  thumbPath: z.string(),
  thumbUrl: z.string(),
  width: z.number().catch(0),
  height: z.number().catch(0),
});

const storedPhotoSchema = legacyImageSchema.extend({
  id: z.string().min(1),
  view: z.enum(PHOTO_VIEWS).catch("frente"),
});

const storedGarmentSchema = z.object({
  name: z.string().min(1).catch("Prenda sin nombre"),
  type: z.enum(GARMENT_TYPE_KEYS),
  formality: z.enum(FORMALITIES).catch("casual"),
  seasons: knownValues(SEASONS),
  colorFamilies: knownValues(COLOR_FAMILIES),
  colors: z.array(z.object({ name: z.string(), hex: z.string().regex(HEX) })).catch([]),
  pattern: z.enum(PATTERNS).catch("otro"),
  fit: z.enum(GARMENT_FITS).nullable().catch(null),
  material: z.string().nullable().catch(null),
  size: z.string().nullable().catch(null),
  brand: z.string().nullable().catch(null),
  priceMXN: z.number().nonnegative().nullable().catch(null),
  occasions: knownValues(OCCASIONS),
  styles: knownValues(STYLES),
  description: z.string().catch(""),
  printPlacement: z.enum(PRINT_PLACEMENTS).catch("ninguno"),
  condition: z.enum(GARMENT_CONDITIONS).nullable().catch(null),
  conditionScore: z.number().int().min(CONDITION_SCORE_MIN).max(CONDITION_SCORE_MAX).nullable().catch(null),
  analysis: storedGarmentReviewSchema.nullable().catch(null),
  photos: z
    .array(z.unknown())
    .catch([])
    .transform((list) =>
      list.flatMap((item) => {
        const photo = storedPhotoSchema.safeParse(item);
        return photo.success ? [photo.data] : [];
      }),
    ),
  // Formato anterior (una sola foto): se convierte en galería al leer.
  image: legacyImageSchema.optional().catch(undefined),
  photoView: z.enum(PHOTO_VIEWS).optional().catch(undefined),
  ai: z.object({ model: z.string() }).nullable().catch(null),
  favorite: z.boolean().catch(false),
  archived: z.boolean().catch(false),
  // Las prendas de antes de la lavandería no traen el campo: están limpias.
  laundrySince: z.string().regex(DATE_KEY_PATTERN).nullable().catch(null),
  retired: z
    .object({ destination: z.enum(RETIRE_DESTINATIONS), date: z.string().regex(DATE_KEY_PATTERN) })
    .nullable()
    .catch(null),
  wornDates: z
    .array(z.unknown())
    .catch([])
    .transform((list) =>
      [...new Set(list.filter((day): day is string => typeof day === "string" && DATE_KEY_PATTERN.test(day)))].sort(),
    ),
  createdAt: timestampToDate,
  updatedAt: timestampToDate,
});

/** Convierte un documento de Firestore en prenda; null si le falta lo indispensable (tipo o foto). */
export function parseGarment(id: string, data: unknown): Garment | null {
  const result = storedGarmentSchema.safeParse(data);
  if (!result.success) return null;
  const { image, photoView, photos, ...fields } = result.data;
  const gallery = photos.length ? photos : image ? [{ ...image, id: "main", view: photoView ?? "frente" }] : [];
  if (!gallery.length) return null;
  return { ...fields, photos: gallery.slice(0, MAX_GARMENT_PHOTOS), id, category: GARMENT_TYPES[fields.type] };
}
