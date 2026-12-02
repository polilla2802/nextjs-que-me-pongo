import "server-only";
import { ApiError } from "./http";

/** Fotos que el servidor descarga para la IA (probador y huellas de estilo). */
const MAX_DOWNLOAD_BYTES = 12 * 1024 * 1024;

const INVALID_PHOTO = () => new ApiError(400, "BAD_REQUEST", "Esa foto no es de tu clóset.");

/**
 * Solo acepta URLs de descarga de nuestro bucket y de la carpeta del usuario verificado
 * (así nadie puede pedirle al servidor fotos ajenas ni otras direcciones).
 */
export function ownStoragePath(url: string, uid: string, bucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw INVALID_PHOTO();
  }
  const emulator =
    process.env.NODE_ENV !== "production" &&
    process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true" &&
    parsed.protocol === "http:" &&
    parsed.host === "127.0.0.1:9199";
  const official = parsed.protocol === "https:" && parsed.host === "firebasestorage.googleapis.com";
  const prefix = `/v0/b/${bucket}/o/`;
  if (!bucket || !(official || emulator) || !parsed.pathname.startsWith(prefix)) throw INVALID_PHOTO();
  let objectPath: string;
  try {
    objectPath = decodeURIComponent(parsed.pathname.slice(prefix.length));
  } catch {
    throw INVALID_PHOTO();
  }
  if (!objectPath.startsWith(`users/${uid}/`) || objectPath.split("/").includes("..")) throw INVALID_PHOTO();
  return objectPath;
}

/** Descarga una imagen (JPEG, PNG o WebP) con límite de tiempo y de tamaño. */
export async function fetchImageBytes(url: string): Promise<{ bytes: Buffer; type: string }> {
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: "error" });
  } catch {
    throw new ApiError(503, "AI_UNAVAILABLE", "No se pudo descargar una de las fotos. Intenta de nuevo.");
  }
  const type = (response.headers.get("content-type") ?? "").split(";")[0].trim();
  if (!response.ok || !/^image\/(jpeg|png|webp)$/.test(type)) {
    throw new ApiError(400, "BAD_REQUEST", "No se pudo leer una de las fotos. Vuelve a subirla.");
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_DOWNLOAD_BYTES) throw new ApiError(400, "BAD_REQUEST", "Una de las fotos es demasiado grande.");
  return { bytes, type };
}
