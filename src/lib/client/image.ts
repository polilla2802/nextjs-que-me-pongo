/**
 * Prepara la foto de una prenda en el navegador: JPEG de 1280 px (para guardar y para la IA)
 * y miniatura de 400 px (para la cuadrícula). JPEG porque lo aceptan Claude y FASHN.
 */

export const MAIN_MAX_SIDE = 1280;
export const THUMB_MAX_SIDE = 400;
/** Fotos más grandes que esto ni se intentan (una foto de celular pesa 3–8 MB). */
const MAX_INPUT_BYTES = 40 * 1024 * 1024;

export type PreparedImage = {
  main: Blob;
  thumb: Blob;
  /** JPEG principal en base64 sin prefijo, para /api/ai/*. */
  base64: string;
  /** Miniatura como data URL, para vistas previas ligeras. */
  thumbDataUrl: string;
  width: number;
  height: number;
};

export class ImagePrepError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImagePrepError";
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error("No se pudo leer la imagen"));
    reader.readAsDataURL(blob);
  });
}

async function imageSize(blob: Blob): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(blob);
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return size;
}

export function base64ToDataUrl(base64: string): string {
  return `data:image/jpeg;base64,${base64}`;
}

/** Foto de cuerpo completo para el probador: más resolución que una prenda (FASHN genera hasta 2k). */
export const BODY_MAX_SIDE = 1536;

export function prepareGarmentImage(file: File): Promise<PreparedImage> {
  return prepareImage(file, { maxSide: MAIN_MAX_SIDE, maxSizeMB: 0.9 });
}

export function prepareBodyPhoto(file: File): Promise<PreparedImage> {
  return prepareImage(file, { maxSide: BODY_MAX_SIDE, maxSizeMB: 1.5 });
}

/** Resultado del probador (data URI de FASHN) → JPEG listo para guardar, con miniatura. */
export async function prepareTryOnResult(dataUri: string): Promise<PreparedImage> {
  const blob = await (await fetch(dataUri)).blob();
  return prepareImage(new File([blob], "tryon.jpg", { type: blob.type || "image/jpeg" }), { maxSide: BODY_MAX_SIDE, maxSizeMB: 1.5 });
}

async function prepareImage(file: File, options: { maxSide: number; maxSizeMB: number }): Promise<PreparedImage> {
  if (!file.type.startsWith("image/") && !/\.(heic|heif)$/i.test(file.name)) {
    throw new ImagePrepError("Ese archivo no es una imagen.");
  }
  if (file.size > MAX_INPUT_BYTES) throw new ImagePrepError("La foto pesa demasiado (más de 40 MB).");

  // Se importa aquí para no cargar la librería (y sus workers) hasta que se use.
  const { default: imageCompression } = await import("browser-image-compression");
  try {
    const main = await imageCompression(file, {
      maxWidthOrHeight: options.maxSide,
      maxSizeMB: options.maxSizeMB,
      initialQuality: 0.85,
      fileType: "image/jpeg",
      useWebWorker: true,
    });
    const thumb = await imageCompression(new File([main], "thumb.jpg", { type: "image/jpeg" }), {
      maxWidthOrHeight: THUMB_MAX_SIDE,
      maxSizeMB: 0.12,
      initialQuality: 0.8,
      fileType: "image/jpeg",
      useWebWorker: true,
    });
    const [base64, thumbBase64, size] = await Promise.all([blobToBase64(main), blobToBase64(thumb), imageSize(main)]);
    return { main, thumb, base64, thumbDataUrl: base64ToDataUrl(thumbBase64), ...size };
  } catch {
    throw new ImagePrepError(
      /\.(heic|heif)$/i.test(file.name) || /hei[cf]/i.test(file.type)
        ? "Este navegador no abre fotos HEIC. Expórtala como JPG o súbela desde el celular."
        : "No se pudo leer la foto. Prueba con otra imagen (JPG o PNG).",
    );
  }
}
