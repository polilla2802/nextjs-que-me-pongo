import { z } from "zod";
import {
  BODY_SHAPES,
  BUILDS,
  CLOTHING_LINES,
  COLOR_FAMILIES,
  FIT_PREFERENCES,
  LETTER_SIZES,
  SKIN_TONES,
  STYLES,
  UNDERTONES,
} from "./enums";

export const MIN_BIRTH_YEAR = 1930;
export const MIN_AGE = 10;

const optionalNumber = (min: number, max: number) => z.number().min(min).max(max).optional();

/** Cada paso del onboarding valida solo sus campos. */
export const basicsSchema = z.object({
  displayName: z.string().trim().min(1, "Escribe tu nombre").max(60),
  birthYear: z
    .number({ error: "Escribe tu año de nacimiento" })
    .int()
    .min(MIN_BIRTH_YEAR, "Revisa el año")
    .max(new Date().getFullYear() - MIN_AGE, "Revisa el año"),
  clothingLine: z.enum(CLOTHING_LINES, { error: "Elige una opción" }),
});

export const measurementsSchema = z.object({
  chest: optionalNumber(50, 200),
  waist: optionalNumber(40, 200),
  hips: optionalNumber(50, 200),
  shoulders: optionalNumber(25, 80),
  inseam: optionalNumber(40, 110),
});

export const bodySchema = z.object({
  heightCm: z.number({ error: "Escribe tu estatura" }).min(120, "Revisa la estatura").max(230, "Revisa la estatura"),
  weightKg: z.number({ error: "Escribe tu peso" }).min(30, "Revisa el peso").max(250, "Revisa el peso"),
  build: z.enum(BUILDS, { error: "Elige tu complexión" }),
  bodyShape: z.enum(BODY_SHAPES).optional(),
  measurementsCm: measurementsSchema.optional(),
});

export const coloringSchema = z.object({
  skinTone: z.enum(SKIN_TONES, { error: "Elige tu tono de piel" }),
  undertone: z.enum(UNDERTONES).optional(),
});

export const sizesSchema = z.object({
  sizes: z.object({
    top: z.enum(LETTER_SIZES, { error: "Elige tu talla de playera" }),
    bottom: z.enum(LETTER_SIZES).optional(),
    waistIn: optionalNumber(22, 60),
    shoeMx: optionalNumber(15, 35),
  }),
});

export const tasteSchema = z.object({
  styles: z.array(z.enum(STYLES)).min(1, "Elige al menos un estilo"),
  favoriteColors: z.array(z.enum(COLOR_FAMILIES)),
  avoidColors: z.array(z.enum(COLOR_FAMILIES)),
  fitPreference: z.enum(FIT_PREFERENCES, { error: "Elige cómo te gusta que te quede la ropa" }),
  budgetMXN: optionalNumber(50, 100_000),
  notes: z.string().trim().max(500).optional(),
});

export const profileSchema = basicsSchema
  .extend(bodySchema.shape)
  .extend(coloringSchema.shape)
  .extend(sizesSchema.shape)
  .extend(tasteSchema.shape)
  .extend({
    bodyPhoto: z.object({ path: z.string(), url: z.string() }).optional(),
    onboardingCompleted: z.boolean(),
  });

export type Profile = z.infer<typeof profileSchema>;
/** Lo que hay en Firestore antes de terminar el onboarding (las tallas también se llenan por partes). */
export type ProfileDraft = Partial<Omit<Profile, "sizes">> & { sizes?: Partial<Profile["sizes"]> };

export const ONBOARDING_STEPS = [
  { key: "basicos", label: "Básicos", schema: basicsSchema },
  { key: "cuerpo", label: "Cuerpo", schema: bodySchema },
  { key: "colorimetria", label: "Colorimetría", schema: coloringSchema },
  { key: "tallas", label: "Tallas", schema: sizesSchema },
  { key: "gustos", label: "Gustos", schema: tasteSchema },
] as const;
export type OnboardingStepKey = (typeof ONBOARDING_STEPS)[number]["key"];

export function computeAge(birthYear: number, now = new Date()): number {
  return now.getFullYear() - birthYear;
}

/** El perfil está completo cuando todos los pasos validan (no basta con la bandera). */
export function isProfileComplete(draft: ProfileDraft | null | undefined): draft is Profile {
  if (!draft) return false;
  return ONBOARDING_STEPS.every((step) => step.schema.safeParse(draft).success);
}

/**
 * Convierte lo que venga de Firestore en un borrador tipado.
 * Ignora campos inválidos en vez de tirar todo el perfil.
 */
export function parseProfileDraft(data: unknown): ProfileDraft {
  if (!data || typeof data !== "object") return {};
  const shape = profileSchema.shape;
  const draft: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    const fieldSchema = shape[key as keyof typeof shape];
    if (!fieldSchema) continue;
    const parsed = fieldSchema.safeParse(value);
    if (parsed.success) draft[key] = parsed.data;
  }
  return draft as ProfileDraft;
}

/** Primer paso que falta, para retomar el onboarding donde se quedó. */
export function firstIncompleteStep(draft: ProfileDraft): number {
  const index = ONBOARDING_STEPS.findIndex((step) => !step.schema.safeParse(draft).success);
  return index === -1 ? ONBOARDING_STEPS.length - 1 : index;
}
