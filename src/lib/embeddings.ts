/**
 * Huellas de estilo: embeddings de FashionSigLIP (Marqo, sucesor de FashionCLIP) calculados con la foto
 * principal de cada prenda. Sirven para encontrar prendas parecidas y buscar por texto ("algo elegante
 * para una cena"). Este módulo corre en el navegador y en el servidor: guarda, lee y compara huellas.
 */

export const FASHION_EMBEDDING_MODEL = "Marqo/marqo-fashionSigLIP";
/** Pesos cuantizados a 8 bits: ~205 MB en total, rápidos en CPU y con casi la misma precisión. */
export const FASHION_EMBEDDING_DTYPE = "q8";
/** Va con cada huella guardada: si cambia el modelo o su cuantización, las huellas se recalculan. */
export const FASHION_EMBEDDING_VERSION = `${FASHION_EMBEDDING_MODEL}@${FASHION_EMBEDDING_DTYPE}`;

/** Huella guardada en la prenda (Firestore): de qué foto salió y el vector en base64 (int8, ~1 KB). */
export type StoredEmbedding = { version: string; photoId: string; vector: string };

/**
 * Normaliza el vector y lo guarda en 8 bits por dimensión (de −127 a 127) y en base64.
 * Con vectores normalizados casi no se pierde precisión al comparar, y ocupa 8 veces menos que en float64.
 */
export function encodeEmbedding(values: ArrayLike<number>): string {
  let norm = 0;
  for (let index = 0; index < values.length; index += 1) norm += values[index] * values[index];
  norm = Math.sqrt(norm) || 1;
  const bytes = new Int8Array(values.length);
  for (let index = 0; index < values.length; index += 1) {
    bytes[index] = Math.max(-127, Math.min(127, Math.round((values[index] / norm) * 127)));
  }
  let binary = "";
  for (const byte of new Uint8Array(bytes.buffer)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Lee una huella guardada como vector normalizado; null si está dañada. */
export function decodeEmbedding(encoded: string): Float32Array | null {
  let binary: string;
  try {
    binary = atob(encoded);
  } catch {
    return null;
  }
  if (!binary.length) return null;
  const vector = new Float32Array(binary.length);
  let norm = 0;
  for (let index = 0; index < binary.length; index += 1) {
    const byte = binary.charCodeAt(index);
    const value = byte > 127 ? byte - 256 : byte;
    vector[index] = value;
    norm += value * value;
  }
  norm = Math.sqrt(norm);
  if (!norm) return null;
  for (let index = 0; index < vector.length; index += 1) vector[index] /= norm;
  return vector;
}

/** Similitud coseno entre dos huellas normalizadas (1 = iguales; 0 si no son comparables). */
export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return 0;
  let dot = 0;
  for (let index = 0; index < a.length; index += 1) dot += a[index] * b[index];
  return dot;
}

/** ¿La huella corresponde al modelo actual y a la foto principal de ahora? */
export function embeddingIsCurrent(embedding: StoredEmbedding | null, mainPhotoId: string | undefined): boolean {
  return Boolean(embedding && mainPhotoId && embedding.version === FASHION_EMBEDDING_VERSION && embedding.photoId === mainPhotoId);
}

/** Ordena por parecido con una huella, de más a menos. */
export function rankBySimilarity<T>(
  query: Float32Array,
  candidates: ReadonlyArray<T>,
  vectorOf: (candidate: T) => Float32Array | undefined,
): Array<{ item: T; score: number }> {
  return candidates
    .flatMap((item) => {
      const vector = vectorOf(item);
      return vector ? [{ item, score: cosineSimilarity(query, vector) }] : [];
    })
    .sort((a, b) => b.score - a.score);
}
