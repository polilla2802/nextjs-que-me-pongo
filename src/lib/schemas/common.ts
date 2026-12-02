import { z } from "zod";

/** Piezas de esquema que comparten prendas, outfits y try-ons (sin depender de ninguno, para no crear ciclos). */

/** Timestamp de Firestore (o cualquier objeto con toDate) → Date; null si falta. */
export const timestampToDate = z.unknown().optional().transform((value): Date | null => {
  if (value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function") {
    const date: unknown = value.toDate();
    return date instanceof Date ? date : null;
  }
  return null;
});

/** Lista de textos guardada: descarta lo que no sea texto en vez de tirar todo el documento. */
export const textList = z
  .array(z.unknown())
  .catch([])
  .transform((list) => list.filter((text): text is string => typeof text === "string"));
