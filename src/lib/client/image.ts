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

/**
 * Las fotos que no son la principal van más chicas a la IA que llena la ficha: alcanzan para ver un estampado o un
 * detalle, cuestan menos y caben todas en una petición (ver `MAX_ANALYSIS_TOTAL_BASE64`).
 */
export const AI_EXTRA_MAX_SIDE = 768;
const AI_EXTRA_MAX_MB = 0.25;

/** Una foto ya preparada, reducida para la IA (base64 sin prefijo). Si no se puede reducir, va la original. */
export async function aiExtraPhotoBase64(image: PreparedImage): Promise<string> {
  if (Math.max(image.width, image.height) <= AI_EXTRA_MAX_SIDE && image.main.size <= AI_EXTRA_MAX_MB * 1024 * 1024) return image.base64;
  try {
    const { default: imageCompression } = await import("browser-image-compression");
    const small = await imageCompression(new File([image.main], "ai.jpg", { type: "image/jpeg" }), {
      maxWidthOrHeight: AI_EXTRA_MAX_SIDE,
      maxSizeMB: AI_EXTRA_MAX_MB,
      initialQuality: 0.8,
      fileType: "image/jpeg",
      useWebWorker: true,
    });
    return await blobToBase64(small);
  } catch {
    return image.base64;
  }
}

export function prepareBodyPhoto(file: File): Promise<PreparedImage> {
  return prepareImage(file, { maxSide: BODY_MAX_SIDE, maxSizeMB: 1.5 });
}

// ── Resultado del probador ──
//
// Una vez se guardó una foto del probador completamente en blanco. Hay dos maneras de llegar ahí y las dos
// se cubren: que el navegador no dibuje la foto al volver a comprimirla (browser-image-compression pinta el
// lienzo de blanco antes de dibujar y no avisa si el dibujo falla) o que FASHN devuelva una imagen en blanco.

/** Lado del muestreo para revisar si una imagen es de un solo color. */
const SAMPLE_SIDE = 32;
/** Desviación del brillo (0–255) por debajo de la cual una imagen es de un solo color: blanca, negra, gris… */
const BLANK_STDEV = 4;
/** El JPEG de FASHN se guarda tal cual si pesa menos que esto (Storage acepta hasta 5 MB). */
const MAX_TRYON_BYTES = 4 * 1024 * 1024;

export type ImageSignature = {
  /** false si el navegador no dibujó la imagen: entonces no se sabe cómo es. */
  drawn: boolean;
  mean: number;
  stdev: number;
};

/** Brillo promedio y desviación de unos pixeles RGBA (función pura: se prueba sin navegador). */
export function signatureFromPixels(data: ArrayLike<number>): ImageSignature {
  const count = Math.floor(data.length / 4);
  let sum = 0;
  let sumSquares = 0;
  // Un JPEG decodificado es opaco: un pixel transparente quiere decir que el dibujo no ocurrió.
  let drawn = count > 0;
  for (let index = 0; index < count * 4; index += 4) {
    if (data[index + 3] !== 255) drawn = false;
    const light = 0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2];
    sum += light;
    sumSquares += light * light;
  }
  const mean = count ? sum / count : 0;
  const stdev = count ? Math.sqrt(Math.max(0, sumSquares / count - mean * mean)) : 0;
  return { drawn, mean, stdev };
}

/** De un solo color (como una foto en blanco). Si no se pudo dibujar, no se sabe, y no cuenta como vacía. */
export function isBlankImage(signature: ImageSignature): boolean {
  return signature.drawn && signature.stdev < BLANK_STDEV;
}

type DecodedImage = { image: HTMLImageElement; width: number; height: number; release: () => void };

/** Abre la imagen y espera a que esté decodificada (dibujar una que no lo está no dibuja nada, sin error). */
async function decodeImage(blob: Blob): Promise<DecodedImage> {
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new ImagePrepError("No se pudo leer la foto que generó el probador.");
  }
  return { image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url) };
}

/** Dibuja la imagen en un lienzo de width × height, sin fondo; null si el navegador no da lienzo. */
function drawOnCanvas(decoded: DecodedImage, width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.imageSmoothingQuality = "high";
  context.drawImage(decoded.image, 0, 0, width, height);
  return { canvas, signature: signatureFromPixels(context.getImageData(0, 0, width, height).data) };
}

function sampleSignature(decoded: DecodedImage): ImageSignature {
  try {
    return drawOnCanvas(decoded, SAMPLE_SIDE, SAMPLE_SIDE)?.signature ?? { drawn: false, mean: 0, stdev: 0 };
  } catch {
    return { drawn: false, mean: 0, stdev: 0 };
  }
}

async function dataUriToBlob(dataUri: string): Promise<Blob> {
  try {
    return await (await fetch(dataUri)).blob();
  } catch {
    throw new ImagePrepError("No se pudo leer la foto que generó el probador.");
  }
}

/** ¿La foto que devolvió el probador es de un solo color? (Si no se puede revisar, se da por buena.) */
export async function isBlankTryOnImage(dataUri: string): Promise<boolean> {
  try {
    const decoded = await decodeImage(await dataUriToBlob(dataUri));
    try {
      return isBlankImage(sampleSignature(decoded));
    } finally {
      decoded.release();
    }
  } catch {
    return false;
  }
}

/** Miniatura de 400 px, comprobando que sí se dibujó; null si no (entonces se usa la foto completa). */
async function tryOnThumb(decoded: DecodedImage): Promise<Blob | null> {
  const scale = Math.min(1, THUMB_MAX_SIDE / Math.max(decoded.width, decoded.height));
  const width = Math.max(1, Math.round(decoded.width * scale));
  const height = Math.max(1, Math.round(decoded.height * scale));
  try {
    const drawn = drawOnCanvas(decoded, width, height);
    if (!drawn?.signature.drawn) return null;
    return await new Promise<Blob | null>((resolve) => drawn.canvas.toBlob(resolve, "image/jpeg", 0.8));
  } catch {
    return null;
  }
}

export type PreparedTryOn = { main: Blob; thumb: Blob; width: number; height: number };

/**
 * Resultado del probador (data URI de FASHN) → JPEG y miniatura listos para guardar.
 * El JPEG de FASHN se guarda tal cual: volver a dibujarlo es lo que podía dejarlo en blanco (y le bajaba calidad).
 */
export async function prepareTryOnResult(dataUri: string): Promise<PreparedTryOn> {
  const source = await dataUriToBlob(dataUri);
  const decoded = await decodeImage(source);
  try {
    if (isBlankImage(sampleSignature(decoded))) {
      throw new ImagePrepError("La foto que devolvió el probador salió en blanco, así que no se guardó.");
    }
    let main = source;
    if (source.type !== "image/jpeg" || source.size > MAX_TRYON_BYTES) {
      // Rara vez: FASHN la mandó en otro formato o muy pesada. Se convierte, y se revisa que no haya quedado en blanco.
      main = (await prepareImage(new File([source], "tryon.jpg", { type: source.type || "image/jpeg" }), { maxSide: BODY_MAX_SIDE, maxSizeMB: 1.5 })).main;
      const converted = await decodeImage(main);
      try {
        if (isBlankImage(sampleSignature(converted))) throw new ImagePrepError("No se pudo convertir la foto del probador. Intenta guardarla de nuevo.");
      } finally {
        converted.release();
      }
    }
    const thumb = await tryOnThumb(decoded);
    if (!thumb) console.warn("[probador] el navegador no dibujó la miniatura; se guarda la foto completa como miniatura");
    return { main, thumb: thumb ?? main, width: decoded.width, height: decoded.height };
  } finally {
    decoded.release();
  }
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
