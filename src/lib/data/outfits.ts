"use client";

import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  writeBatch,
  type CollectionReference,
} from "firebase/firestore";
import { useEffect, useState } from "react";
import { getDb } from "@/lib/firebase/client";
import {
  outfitGarmentIds,
  parseSavedOutfit,
  type CabinaDetails,
  type OutfitItems,
  type SavedOutfit,
} from "@/lib/schemas/outfit";

function outfitsCol(uid: string): CollectionReference {
  return collection(getDb(), "users", uid, "outfits");
}

/**
 * Guarda un outfit. Los de La Cabina llevan además para qué se pidieron y por qué funcionan.
 * Con `wornToday` se guarda ya marcado como usado ese día (y se marcan sus prendas).
 */
export async function saveOutfit(
  uid: string,
  input: { title: string; items: OutfitItems; cabina?: CabinaDetails; wornToday?: string },
): Promise<string> {
  const db = getDb();
  const newRef = doc(outfitsCol(uid));
  const batch = writeBatch(db);
  batch.set(newRef, {
    title: input.title,
    items: input.items,
    source: input.cabina ? "cabina" : "manual",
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

export async function deleteOutfit(uid: string, id: string): Promise<void> {
  await deleteDoc(doc(outfitsCol(uid), id));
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
