import { doc, serverTimestamp, setDoc, type DocumentReference } from "firebase/firestore";
import { getDb } from "@/lib/firebase/client";
import type { ProfileDraft } from "@/lib/schemas/profile";

export function profileRef(uid: string): DocumentReference {
  return doc(getDb(), "users", uid);
}

/**
 * Guarda (fusionando) una parte del perfil.
 * `isNew` agrega `createdAt` solo la primera vez.
 */
export async function saveProfile(uid: string, patch: ProfileDraft, { isNew = false } = {}): Promise<void> {
  await setDoc(
    profileRef(uid),
    {
      ...patch,
      updatedAt: serverTimestamp(),
      ...(isNew ? { createdAt: serverTimestamp() } : {}),
    },
    { merge: true },
  );
}
