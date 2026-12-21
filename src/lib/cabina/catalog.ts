import { inLaundry, isAvailable } from "@/lib/closet/laundry";
import { lastWornDate, timesWorn } from "@/lib/closet/stats";
import { MAX_CATALOG_SIZE, type AiCatalogItem, type AiProfile } from "@/lib/schemas/api";
import type { GarmentCategory } from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import { outfitGarmentIds, type OutfitItems } from "@/lib/schemas/outfit";
import { computeAge, type ProfileDraft } from "@/lib/schemas/profile";

/** Ficha de texto de una prenda: lo que leen la IA y las reglas de moda (sin fotos). */
export function toAiCatalogItem(garment: Garment): AiCatalogItem {
  return {
    id: garment.id,
    name: garment.name.slice(0, 80),
    type: garment.type,
    formality: garment.formality,
    seasons: garment.seasons,
    colors: garment.colors.slice(0, 4).map((color) => color.name.slice(0, 30)),
    colorFamilies: garment.colorFamilies.slice(0, 3),
    pattern: garment.pattern,
    printPlacement: garment.printPlacement,
    fit: garment.fit,
    material: garment.material ? garment.material.slice(0, 40) : null,
    occasions: garment.occasions,
    styles: garment.styles.slice(0, 3),
    description: garment.description.slice(0, 300),
    condition: garment.condition,
    conditionScore: garment.conditionScore,
    favorite: garment.favorite,
    timesWorn: timesWorn(garment),
    lastWorn: lastWornDate(garment),
  };
}

const byItemId = (a: AiCatalogItem, b: AiCatalogItem) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Fichas de texto para La Cabina (sin fotos), en orden estable por id: solo las prendas que se pueden usar hoy,
 * ni archivadas ni en la lavandería.
 */
export function toAiCatalog(garments: ReadonlyArray<Garment>): AiCatalogItem[] {
  return garments.filter(isAvailable).map(toAiCatalogItem).sort(byItemId).slice(0, MAX_CATALOG_SIZE);
}

/**
 * El clóset activo más ciertas prendas aunque estén archivadas (las que se analizan).
 * Si hay más del máximo, esas prendas nunca se quedan fuera.
 */
export function toCatalogKeeping(garments: ReadonlyArray<Garment>, keepIds: ReadonlyArray<string>): AiCatalogItem[] {
  const keep = new Set(keepIds);
  const list = garments.filter((garment) => !garment.archived || keep.has(garment.id)).map(toAiCatalogItem).sort(byItemId);
  if (list.length <= MAX_CATALOG_SIZE) return list;
  const kept = list.filter((item) => keep.has(item.id));
  const others = list.filter((item) => !keep.has(item.id)).slice(0, MAX_CATALOG_SIZE - kept.length);
  return [...kept, ...others].sort(byItemId);
}

/**
 * Clóset para analizar un outfit: el activo y sin lo de la lavandería (para recomendar cambios con ropa que sí puede
 * ponerse) más las prendas del outfit, aunque estén archivadas o en la lavandería.
 */
export function toReviewCatalog(garments: ReadonlyArray<Garment>, items: OutfitItems): AiCatalogItem[] {
  const keep = outfitGarmentIds(items);
  return toCatalogKeeping(
    garments.filter((garment) => !inLaundry(garment) || keep.includes(garment.id)),
    keep,
  );
}

/** Lo que la IA necesita del perfil: medidas, colorimetría y gustos (sin nombre ni foto). */
export function toAiProfile(profile: ProfileDraft, now: Date): AiProfile {
  return {
    clothingLine: profile.clothingLine,
    age: profile.birthYear ? computeAge(profile.birthYear, now) : undefined,
    heightCm: profile.heightCm,
    weightKg: profile.weightKg,
    build: profile.build,
    bodyShape: profile.bodyShape,
    skinTone: profile.skinTone,
    undertone: profile.undertone,
    fitPreference: profile.fitPreference,
    styles: profile.styles ?? [],
    favoriteColors: profile.favoriteColors ?? [],
    avoidColors: profile.avoidColors ?? [],
    notes: profile.notes?.slice(0, 500),
  };
}

/** El contador de la pantalla de la película se queda en el máximo de un entero de 32 bits. */
export const MAX_COMBINATIONS = 2_147_483_647;

/**
 * Combinaciones posibles con el clóset: (arriba × abajo + una pieza) × calzado × capas opcionales.
 * Sin las prendas de la lavandería, salvo que se pida contarlas (para saber si lo que falta está ahí).
 */
export function countCombinations(
  garments: ReadonlyArray<Pick<Garment, "category" | "archived"> & { laundrySince?: string | null }>,
  { includeLaundry = false } = {},
): number {
  const counts = new Map<GarmentCategory, number>();
  for (const garment of garments) {
    const usable = includeLaundry ? !garment.archived : isAvailable(garment);
    if (usable) counts.set(garment.category, (counts.get(garment.category) ?? 0) + 1);
  }
  const count = (category: GarmentCategory) => counts.get(category) ?? 0;
  const base = count("top") * count("bottom") + count("onepiece");
  if (base === 0) return 0;
  const total =
    base * Math.max(count("footwear"), 1) * (count("outerwear") + 1) * (count("headwear") + 1) * (count("accessory") + 1);
  return Math.min(total, MAX_COMBINATIONS);
}
