import { FirebaseError } from "firebase/app";
import { deleteObject, getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { getFirebaseStorage } from "@/lib/firebase/client";

/** Las fotos nunca se sobrescriben en la misma ruta: el navegador puede guardarlas en caché un año. */
const IMAGE_METADATA = { contentType: "image/jpeg", cacheControl: "private, max-age=31536000, immutable" };

/** Sube un JPEG a Storage y devuelve su URL de descarga. */
export async function uploadJpeg(path: string, blob: Blob): Promise<string> {
  const objectRef = ref(getFirebaseStorage(), path);
  await uploadBytes(objectRef, blob, IMAGE_METADATA);
  return getDownloadURL(objectRef);
}

async function deleteIfExists(path: string): Promise<void> {
  try {
    await deleteObject(ref(getFirebaseStorage(), path));
  } catch (error) {
    if (!(error instanceof FirebaseError && error.code === "storage/object-not-found")) throw error;
  }
}

/** Borra archivos sin detenerse si alguno ya no existe o falla. */
export async function deletePaths(paths: ReadonlyArray<string | undefined>): Promise<void> {
  await Promise.allSettled(paths.filter((path): path is string => Boolean(path)).map(deleteIfExists));
}

/** Id corto y único para el nombre de un archivo. */
export function newFileId(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
