import type { Garment } from "@/lib/schemas/garment";

/**
 * La lavandería se marca a mano: «A la lavandería», «Ya está limpia» y «Lavé todo». Nada cambia solo.
 * Mientras una prenda está ahí, La Cabina no la usa y el estilista no la propone en sus outfits.
 */
type LaundryState = { laundrySince?: string | null };

export function inLaundry(garment: LaundryState): boolean {
  return garment.laundrySince != null;
}

/** Se puede usar hoy: no está archivada ni en la lavandería. */
export function isAvailable(garment: LaundryState & { archived: boolean }): boolean {
  return !garment.archived && !inLaundry(garment);
}

/** Las prendas activas que están en la lavandería, primero las que llevan más tiempo ahí. */
export function laundryGarments<T extends Pick<Garment, "id" | "archived" | "laundrySince">>(garments: ReadonlyArray<T>): T[] {
  return garments
    .filter((garment) => !garment.archived && inLaundry(garment))
    .sort((a, b) => (a.laundrySince ?? "").localeCompare(b.laundrySince ?? "") || a.id.localeCompare(b.id));
}
