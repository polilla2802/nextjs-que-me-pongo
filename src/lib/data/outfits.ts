"use client";

import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
  writeBatch,
  type CollectionReference,
} from "firebase/firestore";
import { useEffect, useState } from "react";
import { getDb } from "@/lib/firebase/client";
import type { Formality, Occasion, Season } from "@/lib/schemas/enums";
import {
  outfitGarmentIds,
  parseSavedOutfit,
  type CabinaDetails,
  type OutfitItems,
  type OutfitReview,
  type SavedOutfit,
} from "@/lib/schemas/outfit";
import { deleteSharesFor } from "./shares";

function outfitsCol(uid: string): CollectionReference {
  return collection(getDb(), "users", uid, "outfits");
}

/**
 * Guarda un outfit. Los de La Cabina llevan además para qué se pidieron y por qué funcionan;
 * los armados a mano, la formalidad y temporada con que se calificaron (si se eligieron).
 * Con `wornToday` se guarda ya marcado como usado ese día (y se marcan sus prendas).
 */
export async function saveOutfit(
  uid: string,
  input: {
    title: string;
    items: OutfitItems;
    cabina?: CabinaDetails;
    formality?: Formality | null;
    season?: Season | null;
    /** Para qué ocasión es (La Cabina la trae en `cabina`). */
    occasion?: Occasion | null;
    /** Análisis del estilista hecho antes de guardar (en la charola o en La Cabina). */
    analysis?: OutfitReview | null;
    wornToday?: string;
  },
): Promise<string> {
  const db = getDb();
  const newRef = doc(outfitsCol(uid));
  const batch = writeBatch(db);
  batch.set(newRef, {
    title: input.title,
    items: input.items,
    source: input.cabina ? "cabina" : "manual",
    formality: input.formality ?? null,
    season: input.season ?? null,
    occasion: input.occasion ?? null,
    analysis: input.analysis ? storedReview(input.analysis) : null,
    ...(input.cabina ?? {}),
    favorite: false,
    wornDates: input.wornToday ? [input.wornToday] : [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  if (input.wornToday) {
    for (const id of outfitGarmentIds(input.items)) {
      batch.update(doc(db, "users", uid, "garments", id), { wornDates: arrayUnion(input.wornToday), updatedAt: serverTimestamp() });
    }
  }
  await batch.commit();
  return newRef.id;
}

/** El análisis tal como se guarda: la fecha la pone el servidor de Firestore. */
function storedReview(review: OutfitReview) {
  return { ...review, analyzedAt: serverTimestamp() };
}

/** Guarda el análisis del estilista en un outfit (reemplaza el anterior). */
export async function saveOutfitReview(uid: string, id: string, review: OutfitReview): Promise<void> {
  await updateDoc(doc(outfitsCol(uid), id), { analysis: storedReview(review), updatedAt: serverTimestamp() });
}

/** Borra el outfit y sus links para compartir (las prendas y las fotos del probador se quedan). */
export async function deleteOutfit(uid: string, id: string): Promise<void> {
  await deleteDoc(doc(outfitsCol(uid), id));
  await deleteSharesFor(uid, id);
}

/**
 * Cambia el nombre, las prendas o para qué es un outfit guardado.
 * Si cambian las prendas se anota cuándo: el comentario de La Cabina y las fotos del probador
 * anteriores quedan como "de la versión original".
 */
export async function updateOutfit(
  uid: string,
  id: string,
  patch: { title: string; items: OutfitItems; formality: Formality | null; season: Season | null; occasion: Occasion | null },
  options: { itemsChanged: boolean },
): Promise<void> {
  await updateDoc(doc(outfitsCol(uid), id), {
    ...patch,
    ...(options.itemsChanged ? { itemsEditedAt: serverTimestamp() } : {}),
    updatedAt: serverTimestamp(),
  });
}

/**
 * "Lo usé hoy": marca el día en el outfit y en cada una de sus prendas
 * (las que ya no existen se omiten).
 */
export async function setOutfitWorn(
  uid: string,
  outfit: Pick<SavedOutfit, "id" | "items">,
  day: string,
  worn: boolean,
  existingGarmentIds: ReadonlySet<string>,
): Promise<void> {
  const db = getDb();
  const batch = writeBatch(db);
  const change = worn ? arrayUnion(day) : arrayRemove(day);
  batch.update(doc(outfitsCol(uid), outfit.id), { wornDates: change, updatedAt: serverTimestamp() });
  for (const id of outfitGarmentIds(outfit.items)) {
    if (existingGarmentIds.has(id)) {
      batch.update(doc(db, "users", uid, "garments", id), { wornDates: change, updatedAt: serverTimestamp() });
    }
  }
  await batch.commit();
}

export type OutfitsState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; outfits: SavedOutfit[] };

/** Outfits guardados del usuario, del más nuevo al más viejo. */
export function useSavedOutfits(uid: string): OutfitsState {
  const [snapshot, setSnapshot] = useState<{ uid: string; state: OutfitsState } | null>(null);

  useEffect(
    () =>
      onSnapshot(
        outfitsCol(uid),
        (result) => {
          const outfits = result.docs
            .map((item) => parseSavedOutfit(item.id, item.data({ serverTimestamps: "estimate" })))
            .filter((outfit): outfit is SavedOutfit => outfit != null)
            .sort(
              (a, b) =>
                (b.createdAt?.getTime() ?? Number.MAX_SAFE_INTEGER) - (a.createdAt?.getTime() ?? Number.MAX_SAFE_INTEGER),
            );
          setSnapshot({ uid, state: { status: "ready", outfits } });
        },
        () => setSnapshot({ uid, state: { status: "error", message: "No se pudieron cargar tus outfits." } }),
      ),
    [uid],
  );

  return snapshot?.uid === uid ? snapshot.state : { status: "loading" };
}

export type OutfitState =
  | { status: "loading" }
  | { status: "error"; message: string }
  /** `outfit` es null si no existe (o se acaba de eliminar). */
  | { status: "ready"; outfit: SavedOutfit | null };

/** Un outfit guardado, en tiempo real (vista individual). */
export function useSavedOutfit(uid: string, id: string): OutfitState {
  const [snapshot, setSnapshot] = useState<{ key: string; state: OutfitState } | null>(null);
  const key = `${uid}/${id}`;

  useEffect(
    () =>
      onSnapshot(
        doc(outfitsCol(uid), id),
        (result) => {
          const outfit = result.exists() ? parseSavedOutfit(result.id, result.data({ serverTimestamps: "estimate" })) : null;
          setSnapshot({ key: `${uid}/${id}`, state: { status: "ready", outfit } });
        },
        () => setSnapshot({ key: `${uid}/${id}`, state: { status: "error", message: "No se pudo cargar este outfit." } }),
      ),
    [uid, id],
  );

  return snapshot?.key === key ? snapshot.state : { status: "loading" };
}
