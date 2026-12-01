import { describe, expect, it } from "vitest";
import {
  basicsSchema,
  bodyPhotoFor,
  computeAge,
  firstIncompleteStep,
  getBodyPhotos,
  isProfileComplete,
  parseProfileDraft,
  type Profile,
} from "@/lib/schemas/profile";

const COMPLETE: Profile = {
  displayName: "Jose",
  birthYear: 1994,
  clothingLine: "hombre",
  heightCm: 172,
  weightKg: 78,
  build: "media",
  bodyShape: "rectangulo",
  measurementsCm: { chest: 100, waist: 86 },
  skinTone: "media",
  undertone: "calido",
  sizes: { top: "L", bottom: "M", waistIn: 32, shoeMx: 27 },
  styles: ["casual", "streetwear"],
  favoriteColors: ["negro", "vino"],
  avoidColors: ["amarillo"],
  fitPreference: "regular",
  budgetMXN: 400,
  notes: "Nada de cuello de tortuga",
  onboardingCompleted: true,
};

describe("schemas del perfil", () => {
  it("acepta un perfil completo", () => {
    expect(isProfileComplete(COMPLETE)).toBe(true);
  });

  it("marca incompleto un perfil sin talla de playera", () => {
    const { sizes, ...rest } = COMPLETE;
    expect(sizes).toBeDefined();
    expect(isProfileComplete(rest)).toBe(false);
    expect(firstIncompleteStep(rest)).toBe(3);
  });

  it("empieza en el primer paso si no hay nada", () => {
    expect(isProfileComplete({})).toBe(false);
    expect(isProfileComplete(null)).toBe(false);
    expect(firstIncompleteStep({})).toBe(0);
  });

  it("rechaza años de nacimiento fuera de rango con mensajes en español", () => {
    const result = basicsSchema.safeParse({ displayName: "Jose", birthYear: 1800, clothingLine: "hombre" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Revisa el año");
  });

  it("parseProfileDraft ignora campos inválidos o desconocidos sin perder los válidos", () => {
    const draft = parseProfileDraft({
      displayName: "Jose",
      heightCm: "alto", // tipo incorrecto
      clothingLine: "ninguna", // fuera del enum
      createdAt: { seconds: 1 }, // no es parte del perfil
      styles: ["casual"],
    });
    expect(draft).toEqual({ displayName: "Jose", styles: ["casual"] });
  });

  it("parseProfileDraft conserva la foto de cuerpo completo con su miniatura", () => {
    const bodyPhoto = { path: "users/u/body/b1.jpg", url: "https://x/b1", thumbPath: "users/u/body/b1-thumb.jpg", thumbUrl: "https://x/t", width: 1152, height: 1536 };
    expect(parseProfileDraft({ bodyPhoto }).bodyPhoto).toEqual(bodyPhoto);
    // Formato anterior (sin miniatura) también vale.
    expect(parseProfileDraft({ bodyPhoto: { path: "a", url: "b" } }).bodyPhoto).toEqual({ path: "a", url: "b" });
    expect(parseProfileDraft({ bodyPhoto: { url: "sin ruta" } }).bodyPhoto).toBeUndefined();
  });

  it("una foto por formalidad; la foto única anterior cuenta como Casual", () => {
    const formal = { path: "f", url: "uf" };
    const casual = { path: "c", url: "uc" };
    const legacy = { path: "l", url: "ul" };
    const draft = parseProfileDraft({ bodyPhotos: { formal, casual, semi_formal: { url: "sin ruta" } } });
    expect(getBodyPhotos(draft)).toEqual({ formal, casual });
    // La foto anterior llena Casual solo si no hay una Casual nueva.
    expect(getBodyPhotos({ bodyPhoto: legacy })).toEqual({ casual: legacy });
    expect(getBodyPhotos({ bodyPhoto: legacy, bodyPhotos: { casual } })).toEqual({ casual });
  });

  it("el probador usa la foto de la formalidad o la más parecida", () => {
    const photos = { semi_formal: { path: "sf", url: "1" }, casual: { path: "c", url: "2" } };
    expect(bodyPhotoFor(photos, "semi_formal")).toMatchObject({ formality: "semi_formal", exact: true });
    expect(bodyPhotoFor(photos, "formal")).toMatchObject({ formality: "semi_formal", exact: false });
    expect(bodyPhotoFor(photos, "semi_casual")).toMatchObject({ formality: "casual", exact: false });
    expect(bodyPhotoFor({}, "casual")).toBeNull();
  });

  it("parseProfileDraft tolera documentos vacíos", () => {
    expect(parseProfileDraft(undefined)).toEqual({});
    expect(parseProfileDraft("x")).toEqual({});
  });

  it("calcula la edad a partir del año", () => {
    expect(computeAge(1994, new Date("2026-12-01"))).toBe(32);
  });
});
