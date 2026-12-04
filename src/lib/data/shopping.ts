"use client";

import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type CollectionReference,
} from "firebase/firestore";
import { useEffect, useState } from "react";
import type { PreparedImage } from "@/lib/client/image";
import { getDb } from "@/lib/firebase/client";
import { parseShoppingList, type ProductPhoto, type ShoppingList, type ShoppingResponse } from "@/lib/schemas/shopping";
import { deletePaths, newFileId, uploadJpeg } from "./storage";

function listsCol(uid: string): CollectionReference {
  return collection(getDb(), "users", uid, "shoppingLists");
}

/** Guarda la lista que armó la IA y devuelve su id. */
export async function saveShoppingList(
  uid: string,
  input: { goal: string; budgetMXN: number | null; response: ShoppingResponse },
): Promise<string> {
  const newRef = doc(listsCol(uid));
  await setDoc(newRef, {
    goal: input.goal,
    budgetMXN: input.budgetMXN,
    summary: input.response.summary,
    suggestions: input.response.suggestions,
    photos: {},
    model: input.response.model,
    estimatedUSD: input.response.estimatedUSD,
    createdAt: serverTimestamp(),
  });
  return newRef.id;
}

/** Borra la lista y las fotos de productos que se subieron a ella (los try-ons se quedan en el probador). */
export async function deleteShoppingList(uid: string, list: Pick<ShoppingList, "id" | "photos">): Promise<void> {
  await deleteDoc(doc(listsCol(uid), list.id));
  await deletePaths(Object.values(list.photos).flatMap((photo) => [photo.path, photo.thumbPath]));
}

/**
 * Sube la foto del producto que la persona encontró en SHEIN y la liga a su sugerencia.
 * Si ya había una, la reemplaza y borra la anterior.
 */
export async function saveProductPhoto(
  uid: string,
  listId: string,
  suggestionId: string,
  image: PreparedImage,
  previous: ProductPhoto | undefined,
): Promise<ProductPhoto> {
  const base = `users/${uid}/uploads/${newFileId("u")}`;
  const paths = { path: `${base}.jpg`, thumbPath: `${base}-thumb.jpg` };
  try {
    const [url, thumbUrl] = await Promise.all([uploadJpeg(paths.path, image.main), uploadJpeg(paths.thumbPath, image.thumb)]);
    const photo: ProductPhoto = { ...paths, url, thumbUrl, width: image.width, height: image.height };
    await updateDoc(doc(listsCol(uid), listId), { [`photos.${suggestionId}`]: photo });
    if (previous) await deletePaths([previous.path, previous.thumbPath]);
    return photo;
  } catch (error) {
    await deletePaths([paths.path, paths.thumbPath]);
    throw error;
  }
}

/** Quita la foto del producto de una sugerencia. */
export async function removeProductPhoto(uid: string, listId: string, suggestionId: string, photo: ProductPhoto): Promise<void> {
  await updateDoc(doc(listsCol(uid), listId), { [`photos.${suggestionId}`]: deleteField() });
  await deletePaths([photo.path, photo.thumbPath]);
}

export type ShoppingListsState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; lists: ShoppingList[] };

/** Listas de compras del usuario, de la más nueva a la más vieja. */
export function useShoppingLists(uid: string): ShoppingListsState {
  const [snapshot, setSnapshot] = useState<{ uid: string; state: ShoppingListsState } | null>(null);

  useEffect(
    () =>
      onSnapshot(
        listsCol(uid),
        (result) => {
          const lists = result.docs
            .map((item) => parseShoppingList(item.id, item.data({ serverTimestamps: "estimate" })))
            .filter((list): list is ShoppingList => list != null)
            .sort(
              (a, b) =>
                (b.createdAt?.getTime() ?? Number.MAX_SAFE_INTEGER) - (a.createdAt?.getTime() ?? Number.MAX_SAFE_INTEGER),
            );
          setSnapshot({ uid, state: { status: "ready", lists } });
        },
        () => setSnapshot({ uid, state: { status: "error", message: "No se pudieron cargar tus listas." } }),
      ),
    [uid],
  );

  return snapshot?.uid === uid ? snapshot.state : { status: "loading" };
}
