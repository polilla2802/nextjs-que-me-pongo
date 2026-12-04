import { deleteField, doc, serverTimestamp, setDoc, updateDoc, type DocumentReference } from "firebase/firestore";
import type { PreparedImage } from "@/lib/client/image";
import { getDb } from "@/lib/firebase/client";
import type { Formality } from "@/lib/schemas/enums";
import type { BodyPhoto, BodyPhotos, City, ProfileDraft } from "@/lib/schemas/profile";
import { deletePaths, newFileId, uploadJpeg } from "./storage";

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

/** Guarda la ciudad del clima, o la quita (null). */
export async function saveCity(uid: string, city: City | null): Promise<void> {
  await setDoc(profileRef(uid), { city: city ?? deleteField(), updatedAt: serverTimestamp() }, { merge: true });
}

/**
 * Guarda el mapa completo de fotos por formalidad (reemplaza el anterior)
 * y quita el campo del formato de una sola foto.
 */
async function writeBodyPhotos(uid: string, photos: BodyPhotos): Promise<void> {
  await updateDoc(profileRef(uid), { bodyPhotos: photos, bodyPhoto: deleteField(), updatedAt: serverTimestamp() });
}

/**
 * Sube la foto de cuerpo completo de una formalidad (y su miniatura).
 * `current` son las fotos actuales (de getBodyPhotos); la que se reemplaza se borra al final.
 */
export async function uploadBodyPhoto(uid: string, formality: Formality, image: PreparedImage, current: BodyPhotos): Promise<BodyPhoto> {
  const base = `users/${uid}/body/${formality}-${newFileId("b")}`;
  const paths = { path: `${base}.jpg`, thumbPath: `${base}-thumb.jpg` };
  try {
    const [url, thumbUrl] = await Promise.all([uploadJpeg(paths.path, image.main), uploadJpeg(paths.thumbPath, image.thumb)]);
    const photo: BodyPhoto = { ...paths, url, thumbUrl, width: image.width, height: image.height };
    await writeBodyPhotos(uid, { ...current, [formality]: photo });
    const previous = current[formality];
    if (previous) await deletePaths([previous.path, previous.thumbPath]);
    return photo;
  } catch (error) {
    await deletePaths([paths.path, paths.thumbPath]);
    throw error;
  }
}

export async function removeBodyPhoto(uid: string, formality: Formality, current: BodyPhotos): Promise<void> {
  const photo = current[formality];
  const rest = { ...current };
  delete rest[formality];
  await writeBodyPhotos(uid, rest);
  if (photo) await deletePaths([photo.path, photo.thumbPath]);
}
