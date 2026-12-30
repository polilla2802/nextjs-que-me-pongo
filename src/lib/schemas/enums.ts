/**
 * Taxonomía compartida entre cliente, servidor y prompts de IA.
 * Las llaves van en español sin acentos (se guardan en Firestore);
 * las etiquetas son lo que ve el usuario.
 */

type Labeled<K extends string> = Readonly<Record<K, string>>;

// ── Prendas ────────────────────────────────────────────────────────────────

export const GARMENT_CATEGORIES = [
  "top",
  "bottom",
  "onepiece",
  "outerwear",
  "footwear",
  "headwear",
  "accessory",
] as const;
export type GarmentCategory = (typeof GARMENT_CATEGORIES)[number];

export const GARMENT_CATEGORY_LABELS: Labeled<GarmentCategory> = {
  top: "Tops",
  bottom: "Pantalones y shorts",
  onepiece: "Una pieza",
  outerwear: "Chamarras y sacos",
  footwear: "Calzado",
  headwear: "Gorras y sombreros",
  accessory: "Accesorios",
};

/** Tipo de prenda → categoría (slot del outfit). */
export const GARMENT_TYPES = {
  playera: "top",
  camisa: "top",
  guayabera: "top",
  polo: "top",
  blusa: "top",
  top: "top",
  sueter: "top",
  sudadera: "top",
  pantalon: "bottom",
  jeans: "bottom",
  pants: "bottom",
  shorts: "bottom",
  falda: "bottom",
  vestido: "onepiece",
  overol: "onepiece",
  chamarra: "outerwear",
  saco: "outerwear",
  abrigo: "outerwear",
  chaleco: "outerwear",
  rompevientos: "outerwear",
  tenis: "footwear",
  zapatos: "footwear",
  botas: "footwear",
  mocasines: "footwear",
  sandalias: "footwear",
  gorra: "headwear",
  sombrero: "headwear",
  gorro: "headwear",
  cinturon: "accessory",
  reloj: "accessory",
  lentes: "accessory",
  bolsa: "accessory",
  mochila: "accessory",
  bufanda: "accessory",
  corbata: "accessory",
  joyeria: "accessory",
} as const satisfies Record<string, GarmentCategory>;
export type GarmentType = keyof typeof GARMENT_TYPES;
export const GARMENT_TYPE_KEYS = Object.keys(GARMENT_TYPES) as [GarmentType, ...GarmentType[]];

export const GARMENT_TYPE_LABELS: Labeled<GarmentType> = {
  playera: "Playeras",
  camisa: "Camisas",
  guayabera: "Guayaberas",
  polo: "Polos",
  blusa: "Blusas",
  top: "Tops",
  sueter: "Suéteres",
  sudadera: "Sudaderas",
  pantalon: "Pantalones",
  jeans: "Jeans",
  pants: "Pants y joggers",
  shorts: "Shorts",
  falda: "Faldas",
  vestido: "Vestidos",
  overol: "Overoles",
  chamarra: "Chamarras",
  saco: "Sacos y blazers",
  abrigo: "Abrigos",
  chaleco: "Chalecos",
  rompevientos: "Rompevientos",
  tenis: "Tenis",
  zapatos: "Zapatos",
  botas: "Botas",
  mocasines: "Mocasines",
  sandalias: "Sandalias",
  gorra: "Gorras",
  sombrero: "Sombreros",
  gorro: "Gorros",
  cinturon: "Cinturones",
  reloj: "Relojes",
  lentes: "Lentes",
  bolsa: "Bolsas",
  mochila: "Mochilas",
  bufanda: "Bufandas",
  corbata: "Corbatas",
  joyeria: "Joyería",
};

/** Nombre en singular, para la ficha de una prenda. */
export const GARMENT_TYPE_NAMES: Labeled<GarmentType> = {
  playera: "Playera",
  camisa: "Camisa",
  guayabera: "Guayabera",
  polo: "Polo",
  blusa: "Blusa",
  top: "Top",
  sueter: "Suéter",
  sudadera: "Sudadera",
  pantalon: "Pantalón",
  jeans: "Jeans",
  pants: "Pants o jogger",
  shorts: "Shorts",
  falda: "Falda",
  vestido: "Vestido",
  overol: "Overol",
  chamarra: "Chamarra",
  saco: "Saco o blazer",
  abrigo: "Abrigo",
  chaleco: "Chaleco",
  rompevientos: "Rompevientos",
  tenis: "Tenis",
  zapatos: "Zapatos",
  botas: "Botas",
  mocasines: "Mocasines",
  sandalias: "Sandalias",
  gorra: "Gorra",
  sombrero: "Sombrero",
  gorro: "Gorro",
  cinturon: "Cinturón",
  reloj: "Reloj",
  lentes: "Lentes",
  bolsa: "Bolsa",
  mochila: "Mochila",
  bufanda: "Bufanda",
  corbata: "Corbata",
  joyeria: "Joyería",
};

/** Las cuatro formalidades del tablero de la cabina. */
export const FORMALITIES = ["formal", "semi_formal", "semi_casual", "casual"] as const;
export type Formality = (typeof FORMALITIES)[number];
export const FORMALITY_LABELS: Labeled<Formality> = {
  formal: "Formal",
  semi_formal: "Semi formal",
  semi_casual: "Semi casual",
  casual: "Casual",
};

/** Una prenda sin temporadas marcadas se considera de todo el año. */
export const SEASONS = ["invierno", "verano"] as const;
export type Season = (typeof SEASONS)[number];
export const SEASON_LABELS: Labeled<Season> = { invierno: "Invierno", verano: "Verano" };

export const OCCASIONS = ["cita", "trabajo", "cena", "fiesta", "viaje", "deporte", "diario"] as const;
export type Occasion = (typeof OCCASIONS)[number];
export const OCCASION_LABELS: Labeled<Occasion> = {
  cita: "Cita",
  trabajo: "Trabajo",
  cena: "Cena",
  fiesta: "Fiesta",
  viaje: "Viaje",
  deporte: "Deporte",
  diario: "Día a día",
};

export const STYLES = [
  "casual",
  "streetwear",
  "minimalista",
  "clasico",
  "smart_casual",
  "deportivo",
  "elegante",
  "vintage",
  "urbano",
  "bohemio",
] as const;
export type Style = (typeof STYLES)[number];
export const STYLE_LABELS: Labeled<Style> = {
  casual: "Casual",
  streetwear: "Streetwear",
  minimalista: "Minimalista",
  clasico: "Clásico",
  smart_casual: "Smart casual",
  deportivo: "Deportivo",
  elegante: "Elegante",
  vintage: "Vintage",
  urbano: "Urbano",
  bohemio: "Bohemio",
};

/** Estado de la prenda: lo marca la persona a mano (la IA no lo adivina). */
export const GARMENT_CONDITIONS = ["nueva", "usada", "vieja"] as const;
export type GarmentCondition = (typeof GARMENT_CONDITIONS)[number];
export const GARMENT_CONDITION_INFO: Readonly<Record<GarmentCondition, { label: string; hint: string }>> = {
  nueva: { label: "Nueva", hint: "Sin uso o casi sin uso" },
  usada: { label: "Usada", hint: "Con uso, pero en buen estado" },
  vieja: { label: "Vieja", hint: "Desgastada: deslavada, con bolitas o detalles" },
};

export const LETTER_SIZES = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL", "XXXXL", "Unitalla"] as const;
export type LetterSize = (typeof LETTER_SIZES)[number];

// ── Colores (filtros de la tienda y gustos del perfil) ──────────────────────

export const COLOR_FAMILIES = [
  "negro",
  "blanco",
  "gris",
  "caqui",
  "beige",
  "marron",
  "rojo",
  "vino",
  "rosa",
  "naranja",
  "amarillo",
  "verde",
  "azul",
  "azul_marino",
  "morado",
  "multicolor",
] as const;
export type ColorFamily = (typeof COLOR_FAMILIES)[number];

/** `hex` es la muestra que se pinta en los filtros; multicolor usa un degradado. */
export const COLOR_FAMILY_INFO: Readonly<Record<ColorFamily, { label: string; hex: string }>> = {
  negro: { label: "Negro", hex: "#111111" },
  blanco: { label: "Blanco", hex: "#FFFFFF" },
  gris: { label: "Gris", hex: "#A3A3A3" },
  caqui: { label: "Caqui", hex: "#C8B48A" },
  beige: { label: "Beige", hex: "#E8D9C0" },
  marron: { label: "Marrón", hex: "#8B5A3C" },
  rojo: { label: "Rojo", hex: "#D62828" },
  vino: { label: "Vino", hex: "#7B1E3A" },
  rosa: { label: "Rosa", hex: "#F4A6C0" },
  naranja: { label: "Naranja", hex: "#F28C38" },
  amarillo: { label: "Amarillo", hex: "#F6D04D" },
  verde: { label: "Verde", hex: "#3E8E55" },
  azul: { label: "Azul", hex: "#3B6FD8" },
  azul_marino: { label: "Azul marino", hex: "#1F2F5C" },
  morado: { label: "Morado", hex: "#8E5BD0" },
  multicolor: { label: "Multicolor", hex: "#F28C38" },
};

// ── Perfil ─────────────────────────────────────────────────────────────────

export const CLOTHING_LINES = ["hombre", "mujer", "ambas"] as const;
export type ClothingLine = (typeof CLOTHING_LINES)[number];
export const CLOTHING_LINE_LABELS: Labeled<ClothingLine> = {
  hombre: "Hombre",
  mujer: "Mujer",
  ambas: "Ambas",
};

export const BUILDS = ["delgada", "atletica", "media", "robusta"] as const;
export type Build = (typeof BUILDS)[number];
export const BUILD_LABELS: Labeled<Build> = {
  delgada: "Delgada",
  atletica: "Atlética",
  media: "Media",
  robusta: "Robusta",
};

export const BODY_SHAPES = [
  "rectangulo",
  "triangulo",
  "triangulo_invertido",
  "ovalo",
  "trapecio",
  "reloj_de_arena",
  "pera",
  "manzana",
] as const;
export type BodyShape = (typeof BODY_SHAPES)[number];
export const BODY_SHAPE_INFO: Readonly<Record<BodyShape, { label: string; hint: string }>> = {
  rectangulo: { label: "Rectángulo", hint: "Hombros, cintura y cadera parecidos" },
  triangulo: { label: "Triángulo", hint: "Cadera más ancha que los hombros" },
  triangulo_invertido: { label: "Triángulo invertido", hint: "Hombros más anchos que la cadera" },
  ovalo: { label: "Óvalo", hint: "Más volumen en el abdomen" },
  trapecio: { label: "Trapecio", hint: "Hombros algo más anchos, cintura definida" },
  reloj_de_arena: { label: "Reloj de arena", hint: "Busto y cadera parecidos, cintura marcada" },
  pera: { label: "Pera", hint: "Cadera y muslos más anchos que el busto" },
  manzana: { label: "Manzana", hint: "Más volumen en torso y abdomen" },
};

export const SKIN_TONES = ["muy_clara", "clara", "media", "morena", "oscura"] as const;
export type SkinTone = (typeof SKIN_TONES)[number];
export const SKIN_TONE_INFO: Readonly<Record<SkinTone, { label: string; hex: string }>> = {
  muy_clara: { label: "Muy clara", hex: "#F6DCC8" },
  clara: { label: "Clara", hex: "#E9BE9C" },
  media: { label: "Media", hex: "#C9915F" },
  morena: { label: "Morena", hex: "#9A6640" },
  oscura: { label: "Oscura", hex: "#5E3B24" },
};

export const UNDERTONES = ["frio", "calido", "neutro"] as const;
export type Undertone = (typeof UNDERTONES)[number];
export const UNDERTONE_INFO: Readonly<Record<Undertone, { label: string; hint: string }>> = {
  frio: { label: "Frío", hint: "Venas azuladas; te va mejor la plata" },
  calido: { label: "Cálido", hint: "Venas verdosas; te va mejor el dorado" },
  neutro: { label: "Neutro", hint: "Mezcla de ambas; te van los dos metales" },
};

export const FIT_PREFERENCES = ["ajustado", "regular", "holgado"] as const;
export type FitPreference = (typeof FIT_PREFERENCES)[number];
export const FIT_PREFERENCE_LABELS: Labeled<FitPreference> = {
  ajustado: "Ajustado",
  regular: "Regular",
  holgado: "Holgado / oversized",
};
