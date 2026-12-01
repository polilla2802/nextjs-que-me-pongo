import { addDays, daysBetween, localDateKey } from "@/lib/dates";
import type { Garment } from "@/lib/schemas/garment";

/** Días sin usar a partir de los cuales una prenda se marca como "sin usar". */
export const UNUSED_DAYS = 30;
/** Días que una prenda recién subida se muestra como "Nueva". */
export const NEW_DAYS = 7;

export function timesWorn(garment: Garment): number {
  return garment.wornDates.length;
}

export function lastWornDate(garment: Garment): string | null {
  return garment.wornDates.at(-1) ?? null;
}

export function wornOn(garment: Garment, day: string): boolean {
  return garment.wornDates.includes(day);
}

/** Precio entre veces usada; null si no hay precio o nunca se usó. */
export function costPerUse(garment: Garment): number | null {
  const uses = timesWorn(garment);
  if (garment.priceMXN == null || uses === 0) return null;
  return garment.priceMXN / uses;
}

function createdKey(garment: Garment): string | null {
  return garment.createdAt ? localDateKey(garment.createdAt) : null;
}

export function isNewGarment(garment: Garment, today: string): boolean {
  const created = createdKey(garment);
  return created != null && today !== "" && daysBetween(created, today) < NEW_DAYS;
}

/**
 * Lleva 30 días o más sin usarse. Una prenda nunca usada solo cuenta
 * cuando ya tiene 30 días en el clóset (las recién subidas no).
 */
export function isUnused(garment: Garment, today: string): boolean {
  if (today === "") return false;
  const reference = lastWornDate(garment) ?? createdKey(garment);
  return reference != null && reference <= addDays(today, -UNUSED_DAYS);
}

/** La prenda más usada (si alguna se ha usado), para la insignia "#1 Más usada". */
export function mostWornId(garments: ReadonlyArray<Garment>): string | null {
  let best: Garment | null = null;
  for (const garment of garments) {
    if (garment.archived || timesWorn(garment) === 0) continue;
    if (!best || timesWorn(garment) > timesWorn(best)) best = garment;
  }
  return best?.id ?? null;
}

export function describeTimesWorn(garment: Garment): string {
  const uses = timesWorn(garment);
  if (uses === 0) return "Sin usar";
  return uses === 1 ? "Usada 1 vez" : `Usada ${uses} veces`;
}
