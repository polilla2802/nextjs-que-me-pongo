import { collection, deleteDoc, doc, getDocs, query, serverTimestamp, setDoc, where, type CollectionReference } from "firebase/firestore";
import { getDb } from "@/lib/firebase/client";
import { shareChoices, type ShareData } from "@/lib/schemas/share";

/** Links para compartir: shares/{id}, públicos por id (ver firestore.rules). */
function sharesCol(): CollectionReference {
  return collection(getDb(), "shares");
}

/** Un id nuevo para un link (Firestore lo genera en el navegador, sin escribir nada todavía). */
export function newShareId(): string {
  return doc(sharesCol()).id;
}

function sharesFor(uid: string, refId: string) {
  return query(sharesCol(), where("ownerUid", "==", uid), where("refId", "==", refId));
}

/**
 * El link que ya existe para esa prenda u outfit (si hubiera varios, el primero), y lo que se eligió para él:
 * si lleva la foto del probador y si comparte el análisis del estilista.
 */
export async function findShare(uid: string, refId: string): Promise<{ id: string; withTryOn: boolean; withAnalysis: boolean } | null> {
  const snapshot = await getDocs(sharesFor(uid, refId));
  const first = snapshot.docs[0];
  if (!first) return null;
  return { id: first.id, ...shareChoices(first.get("outfit")) };
}

/**
 * Publica el link con los datos de ahora: actualiza el que ya existe o lo crea con ese id.
 * Cada escritura reemplaza la prenda o el outfit completos, y escribir dos veces con el mismo id no crea dos links.
 */
export async function saveShare(id: string, data: ShareData, exists: boolean): Promise<void> {
  await setDoc(
    doc(sharesCol(), id),
    { ...data, ...(exists ? {} : { createdAt: serverTimestamp() }), updatedAt: serverTimestamp() },
    { merge: true },
  );
}

/** "Dejar de compartir": el link deja de funcionar. */
export async function deleteShare(id: string): Promise<void> {
  await deleteDoc(doc(sharesCol(), id));
}

/** Borra los links de una prenda u outfit que se eliminó. Si falla (sin conexión), no detiene lo demás. */
export async function deleteSharesFor(uid: string, refId: string): Promise<void> {
  try {
    const snapshot = await getDocs(sharesFor(uid, refId));
    await Promise.all(snapshot.docs.map((item) => deleteDoc(item.ref)));
  } catch {
    // El link queda, pero la página pública ya no tiene qué mostrar de esa prenda.
  }
}
