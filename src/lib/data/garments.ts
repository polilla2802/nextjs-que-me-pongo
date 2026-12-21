import { FirebaseError } from "firebase/app";
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type CollectionReference,
  type DocumentReference,
} from "firebase/firestore";
import type { PreparedImage } from "@/lib/client/image";
import { getDb } from "@/lib/firebase/client";
import { GARMENT_TYPES } from "@/lib/schemas/enums";
import { deleteSharesFor } from "./shares";
import { deletePaths, newFileId, uploadJpeg } from "./storage";
import {
  MAX_GARMENT_PHOTOS,
  type Garment,
  type GarmentFields,
  type GarmentPhoto,
  type GarmentRetirement,
  type PhotoView,
} from "@/lib/schemas/garment";
import type { GarmentReview } from "@/lib/schemas/garment-review";

export function garmentsCol(uid: string): CollectionReference {
  return collection(getDb(), "users", uid, "garments");
}

function garmentRef(uid: string, id: string): DocumentReference {
  return doc(garmentsCol(uid), id);
}

/** Al guardar la galería se quitan los campos del formato anterior (una sola foto). */
const LEGACY_PHOTO_FIELDS = { image: deleteField(), photoView: deleteField() };

export type NewPhoto = { image: PreparedImage; view: PhotoView };

async function deletePhotoFiles(photos: ReadonlyArray<Pick<GarmentPhoto, "path" | "thumbPath">>): Promise<void> {
  await deletePaths(photos.flatMap((photo) => [photo.path, photo.thumbPath]));
}

/** Sube una foto (principal + miniatura). Si falla a medias, borra lo que alcanzó a subir. */
async function uploadPhoto(uid: string, garmentId: string, photo: NewPhoto): Promise<GarmentPhoto> {
  const id = newFileId("p");
  const base = `users/${uid}/garments/${garmentId}/${id}`;
  const paths = { path: `${base}.jpg`, thumbPath: `${base}-thumb.jpg` };
  try {
    const [url, thumbUrl] = await Promise.all([uploadJpeg(paths.path, photo.image.main), uploadJpeg(paths.thumbPath, photo.image.thumb)]);
    return { id, ...paths, url, thumbUrl, width: photo.image.width, height: photo.image.height, view: photo.view };
  } catch (error) {
    await deletePhotoFiles([paths]);
    throw error;
  }
}

/** Sube varias fotos en orden, una por una; si alguna falla, borra las anteriores. */
async function uploadPhotos(uid: string, garmentId: string, photos: ReadonlyArray<NewPhoto>): Promise<GarmentPhoto[]> {
  const uploaded: GarmentPhoto[] = [];
  try {
    for (const photo of photos) uploaded.push(await uploadPhoto(uid, garmentId, photo));
    return uploaded;
  } catch (error) {
    await deletePhotoFiles(uploaded);
    throw error;
  }
}

/**
 * Guarda la prenda completa: fotos a Storage y ficha a Firestore.
 * La primera foto es la principal. Si la ficha no se guarda, borra las fotos para no dejarlas huérfanas.
 */
export async function createGarment(
  uid: string,
  input: { fields: GarmentFields; photos: ReadonlyArray<NewPhoto>; aiModel: string | null },
): Promise<string> {
  const newRef = doc(garmentsCol(uid));
  const photos = await uploadPhotos(uid, newRef.id, input.photos.slice(0, MAX_GARMENT_PHOTOS));
  try {
    await setDoc(newRef, {
      ...input.fields,
      category: GARMENT_TYPES[input.fields.type],
      photos,
      ai: input.aiModel ? { model: input.aiModel, analyzedAt: serverTimestamp() } : null,
      favorite: false,
      archived: false,
      laundrySince: null,
      wornDates: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return newRef.id;
  } catch (error) {
    await deletePhotoFiles(photos);
    throw error;
  }
}

export async function updateGarmentFields(uid: string, id: string, fields: GarmentFields): Promise<void> {
  await updateDoc(garmentRef(uid, id), {
    ...fields,
    category: GARMENT_TYPES[fields.type],
    updatedAt: serverTimestamp(),
  });
}

/** Guarda el análisis del estilista en la prenda (reemplaza el anterior); la fecha la pone Firestore. */
export async function saveGarmentReview(uid: string, id: string, review: GarmentReview): Promise<void> {
  await updateDoc(garmentRef(uid, id), { analysis: { ...review, analyzedAt: serverTimestamp() } });
}

/** Agrega fotos al final de la galería. */
export async function addGarmentPhotos(uid: string, garment: Pick<Garment, "id" | "photos">, photos: ReadonlyArray<NewPhoto>): Promise<void> {
  const room = MAX_GARMENT_PHOTOS - garment.photos.length;
  if (room <= 0) return;
  const uploaded = await uploadPhotos(uid, garment.id, photos.slice(0, room));
  try {
    await updateDoc(garmentRef(uid, garment.id), {
      photos: [...garment.photos, ...uploaded],
      ...LEGACY_PHOTO_FIELDS,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    await deletePhotoFiles(uploaded);
    throw error;
  }
}

/** Guarda la galería con otro orden o con vistas corregidas (la primera es la principal). */
export async function saveGarmentPhotos(uid: string, garmentId: string, photos: ReadonlyArray<GarmentPhoto>): Promise<void> {
  if (!photos.length) throw new Error("La prenda necesita al menos una foto");
  await updateDoc(garmentRef(uid, garmentId), { photos, ...LEGACY_PHOTO_FIELDS, updatedAt: serverTimestamp() });
}

/** Quita una foto de la galería y borra sus archivos. La última foto no se puede quitar. */
export async function removeGarmentPhoto(uid: string, garment: Pick<Garment, "id" | "photos">, photoId: string): Promise<void> {
  const photo = garment.photos.find((item) => item.id === photoId);
  const remaining = garment.photos.filter((item) => item.id !== photoId);
  if (!photo || !remaining.length) return;
  await saveGarmentPhotos(uid, garment.id, remaining);
  await deletePhotoFiles([photo]);
}

export async function setGarmentFavorite(uid: string, id: string, favorite: boolean): Promise<void> {
  await updateDoc(garmentRef(uid, id), { favorite, updatedAt: serverTimestamp() });
}

/** Sacarla del archivo también deshace la depuración (vuelve al clóset). */
export async function setGarmentArchived(uid: string, id: string, archived: boolean): Promise<void> {
  await updateDoc(garmentRef(uid, id), { archived, ...(archived ? {} : { retired: null }), updatedAt: serverTimestamp() });
}

/** Depura una prenda (sale del clóset hacia donar, regalar, vender o reciclar) o, con null, la regresa al clóset. */
export async function setGarmentRetired(uid: string, id: string, retired: GarmentRetirement | null): Promise<void> {
  await updateDoc(garmentRef(uid, id), { retired, archived: retired != null, updatedAt: serverTimestamp() });
}

/** «A la lavandería» (con la fecha de hoy) o «Ya está limpia» (null). */
export async function setGarmentLaundry(uid: string, id: string, since: string | null): Promise<void> {
  await updateDoc(garmentRef(uid, id), { laundrySince: since, updatedAt: serverTimestamp() });
}

/** Firestore acepta hasta 500 escrituras por lote. */
const BATCH_SIZE = 400;

/** «Lavé todo»: las prendas que estaban en la lavandería quedan limpias. */
export async function washGarments(uid: string, ids: ReadonlyArray<string>): Promise<void> {
  for (let start = 0; start < ids.length; start += BATCH_SIZE) {
    const batch = writeBatch(getDb());
    for (const id of ids.slice(start, start + BATCH_SIZE)) {
      batch.update(garmentRef(uid, id), { laundrySince: null, updatedAt: serverTimestamp() });
    }
    await batch.commit();
  }
}

/** Marca (o desmarca) que se usó un día. Marcar dos veces el mismo día no suma doble. */
export async function setGarmentWorn(uid: string, id: string, day: string, worn: boolean): Promise<void> {
  await updateDoc(garmentRef(uid, id), {
    wornDates: worn ? arrayUnion(day) : arrayRemove(day),
    updatedAt: serverTimestamp(),
  });
}

/** Borra la ficha, todas sus fotos y sus links para compartir. */
export async function deleteGarment(uid: string, garment: Pick<Garment, "id" | "photos">): Promise<void> {
  await deleteDoc(garmentRef(uid, garment.id));
  await Promise.all([deletePhotoFiles(garment.photos), deleteSharesFor(uid, garment.id)]);
}

/** Mensaje en español para errores de Firestore o Storage al guardar. */
export function describeSaveError(error: unknown): string {
  if (error instanceof FirebaseError) {
    switch (error.code) {
      case "permission-denied":
      case "storage/unauthorized":
        return "Firebase rechazó el guardado. Revisa que las reglas de seguridad estén publicadas.";
      case "storage/quota-exceeded":
        return "Se llenó el espacio de Storage del proyecto.";
      case "storage/retry-limit-exceeded":
      case "unavailable":
        return "Sin conexión con Firebase. Revisa tu internet e intenta de nuevo.";
    }
  }
  return "No se pudo guardar. Intenta de nuevo.";
}
