"use client";

import { collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc, type CollectionReference } from "firebase/firestore";
import { useEffect, useState } from "react";
import { prepareTryOnResult } from "@/lib/client/image";
import { getDb } from "@/lib/firebase/client";
import type { Formality } from "@/lib/schemas/enums";
import type { OutfitItems } from "@/lib/schemas/outfit";
import {
  creditsToUSD,
  parseTryOn,
  type TryOnImage,
  type TryOnMode,
  type TryOnProductRef,
  type TryOnRecord,
  type TryOnSource,
} from "@/lib/schemas/tryon";
import { deletePaths, uploadJpeg } from "./storage";

function tryOnsCol(uid: string): CollectionReference {
  return collection(getDb(), "users", uid, "tryons");
}

/**
 * Guarda el resultado del probador en Storage (JPEG + miniatura) y su registro en Firestore.
 * Va ligado a un outfit guardado o, si es la foto de un producto de SHEIN, a su lista.
 */
export async function saveTryOn(
  uid: string,
  input: {
    outfitId: string | null;
    product: TryOnProductRef | null;
    image: string;
    title: string;
    items: OutfitItems;
    garmentIds: string[];
    formality: Formality | null;
    bodyFormality: Formality | null;
    source: TryOnSource;
    model: string;
    mode: TryOnMode;
    creditsUsed: number;
  },
): Promise<string> {
  const newRef = doc(tryOnsCol(uid));
  const prepared = await prepareTryOnResult(input.image);
  const base = `users/${uid}/tryons/${newRef.id}`;
  const paths = { path: `${base}.jpg`, thumbPath: `${base}-thumb.jpg` };
  try {
    const [url, thumbUrl] = await Promise.all([uploadJpeg(paths.path, prepared.main), uploadJpeg(paths.thumbPath, prepared.thumb)]);
    const image: TryOnImage = { ...paths, url, thumbUrl, width: prepared.width, height: prepared.height };
    await setDoc(newRef, {
      outfitId: input.outfitId,
      product: input.product,
      title: input.title,
      image,
      items: input.items,
      garmentIds: input.garmentIds,
      formality: input.formality,
      bodyFormality: input.bodyFormality,
      source: input.source,
      model: input.model,
      mode: input.mode,
      creditsUsed: input.creditsUsed,
      costUSD: creditsToUSD(input.creditsUsed),
      createdAt: serverTimestamp(),
    });
    return newRef.id;
  } catch (error) {
    await deletePaths([paths.path, paths.thumbPath]);
    throw error;
  }
}

export async function deleteTryOn(uid: string, record: Pick<TryOnRecord, "id" | "image">): Promise<void> {
  await deleteDoc(doc(tryOnsCol(uid), record.id));
  await deletePaths([record.image.path, record.image.thumbPath]);
}

export type TryOnsState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; tryOns: TryOnRecord[] };

/** Try-ons del usuario, del más nuevo al más viejo. */
export function useTryOns(uid: string): TryOnsState {
  const [snapshot, setSnapshot] = useState<{ uid: string; state: TryOnsState } | null>(null);

  useEffect(
    () =>
      onSnapshot(
        tryOnsCol(uid),
        (result) => {
          const tryOns = result.docs
            .map((item) => parseTryOn(item.id, item.data({ serverTimestamps: "estimate" })))
            .filter((record): record is TryOnRecord => record != null)
            .sort(
              (a, b) =>
                (b.createdAt?.getTime() ?? Number.MAX_SAFE_INTEGER) - (a.createdAt?.getTime() ?? Number.MAX_SAFE_INTEGER),
            );
          setSnapshot({ uid, state: { status: "ready", tryOns } });
        },
        () => setSnapshot({ uid, state: { status: "error", message: "No se pudieron cargar tus try-ons." } }),
      ),
    [uid],
  );

  return snapshot?.uid === uid ? snapshot.state : { status: "loading" };
}
