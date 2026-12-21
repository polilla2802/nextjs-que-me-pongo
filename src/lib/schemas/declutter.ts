import { z } from "zod";
import { DATE_KEY_PATTERN } from "@/lib/dates";
import { aiCatalogItemSchema, aiProfileSchema, MAX_CATALOG_SIZE } from "./api";
import { COLOR_FAMILIES, GARMENT_TYPE_KEYS, type ColorFamily, type GarmentType } from "./enums";
import { RETIRE_DESTINATIONS, type RetireDestination } from "./garment";

/** Depuración del clóset con el estilista: qué sacar, a dónde y con qué reemplazarlo en SHEIN. */

/** Cuántas candidatas revisa el estilista como máximo (las reglas mandan las más graves). */
export const MAX_DECLUTTER_REVIEW = 15;
/** Cuántos huecos extra (además de los reemplazos) puede sugerir. */
export const MAX_DECLUTTER_GAPS = 3;

export const declutterRequestSchema = z.object({
  today: z.string().regex(DATE_KEY_PATTERN),
  profile: aiProfileSchema,
  /** El clóset activo (fichas de texto, sin fotos), con las candidatas. */
  catalog: z
    .array(aiCatalogItemSchema)
    .min(1, "Tu clóset está vacío")
    .max(MAX_CATALOG_SIZE, `La depuración trabaja con hasta ${MAX_CATALOG_SIZE} prendas`),
  /** Las que marcaron las reglas, con sus motivos en texto. */
  candidates: z
    .array(z.object({ id: z.string().min(1).max(64), signals: z.array(z.string().max(160)).max(6) }))
    .min(1, "No hay prendas para revisar")
    .max(MAX_DECLUTTER_REVIEW),
});
export type DeclutterRequest = z.infer<typeof declutterRequestSchema>;

// ── Lo que Claude devuelve (salida estructurada; el servidor valida y recorta) ──

const aiReplacementSchema = z.object({
  name: z.string().describe("Prenda concreta para comprar, máximo 8 palabras (p. ej. 'Camisa oxford blanca de manga larga')"),
  type: z.enum(GARMENT_TYPE_KEYS),
  colorFamily: z.enum(COLOR_FAMILIES),
  searchQuery: z.string().describe("Lo que se escribe en el buscador de SHEIN: 2 a 5 palabras en español, sin sección, marca ni talla"),
  why: z.string().describe("Una frase: qué hueco llena y con qué de su clóset combina (por nombre, nunca por id)"),
});

export const aiDeclutterSchema = z.object({
  summary: z.string().describe("2 o 3 frases: cómo está su clóset y la idea de la depuración"),
  items: z
    .array(
      z.object({
        id: z.string().describe("id corto de la prenda candidata (p7)"),
        verdict: z.enum(["depurar", "conservar"]),
        destination: z.enum(RETIRE_DESTINATIONS).nullable().describe("A dónde va si se depura; null si se conserva"),
        reason: z.string().describe("1 o 2 frases: por qué depurarla o conservarla (y cómo usarla si se queda)"),
        replacement: aiReplacementSchema.nullable().describe("Con qué reemplazarla si hace falta; null si no hace falta"),
      }),
    )
    .describe("Una entrada por candidata"),
  gaps: z.array(aiReplacementSchema).describe("Hasta 3 prendas que le faltan al clóset además de los reemplazos; vacío si no"),
});
export type AiDeclutter = z.infer<typeof aiDeclutterSchema>;

// ── Ya validado ─────────────────────────────────────────────────────────────

export type DeclutterReplacement = {
  name: string;
  type: GarmentType;
  colorFamily: ColorFamily;
  searchQuery: string;
  why: string;
};

export type DeclutterVerdict = {
  garmentId: string;
  verdict: "depurar" | "conservar";
  destination: RetireDestination | null;
  reason: string;
  replacement: DeclutterReplacement | null;
};

export type DeclutterResponse = {
  summary: string;
  items: DeclutterVerdict[];
  gaps: DeclutterReplacement[];
  model: string;
  estimatedUSD: number | null;
};

/** El último análisis del estilista, guardado en el navegador. */
export type StoredDeclutter = { createdAt: string; response: DeclutterResponse };

const replacementSchema = z.object({
  name: z.string(),
  type: z.enum(GARMENT_TYPE_KEYS),
  colorFamily: z.enum(COLOR_FAMILIES),
  searchQuery: z.string(),
  why: z.string(),
});

/** Lee lo guardado en el navegador; null si no hay o está dañado. */
export const storedDeclutterSchema = z.object({
  createdAt: z.string(),
  response: z.object({
    summary: z.string(),
    items: z.array(
      z.object({
        garmentId: z.string(),
        verdict: z.enum(["depurar", "conservar"]),
        destination: z.enum(RETIRE_DESTINATIONS).nullable(),
        reason: z.string(),
        replacement: replacementSchema.nullable(),
      }),
    ),
    gaps: z.array(replacementSchema),
    model: z.string(),
    estimatedUSD: z.number().nullable(),
  }),
});
