import { FASHION_EMBEDDING_VERSION } from "@/lib/embeddings";
import { embeddingRequestSchema, type EmbeddingResponse } from "@/lib/schemas/api";
import { requireAiUser } from "@/lib/server/auth";
import { embedEnglishText, embedImage, toEnglishFashionQuery } from "@/lib/server/fashion-embeddings";
import { handleRoute } from "@/lib/server/http";
import { fetchImageBytes, ownStoragePath } from "@/lib/server/storage-images";

/** La primera vez descarga el modelo (~205 MB); después cada huella tarda menos de un segundo. */
export const maxDuration = 300;

/**
 * POST /api/ai/embeddings — huella de estilo (FashionSigLIP) de la foto principal de una prenda,
 * o de una búsqueda en español (se traduce al inglés con Haiku). La comparación se hace en el navegador.
 */
export async function POST(request: Request): Promise<Response> {
  return handleRoute(async () => {
    const user = await requireAiUser(request);
    const input = embeddingRequestSchema.parse(await request.json());
    let body: EmbeddingResponse;
    if (input.kind === "image") {
      ownStoragePath(input.url, user.uid);
      const { bytes, type } = await fetchImageBytes(input.url);
      body = { version: FASHION_EMBEDDING_VERSION, vector: await embedImage(bytes, type), query: null };
    } else {
      const query = await toEnglishFashionQuery(input.text);
      body = { version: FASHION_EMBEDDING_VERSION, vector: await embedEnglishText(query), query };
    }
    return Response.json(body);
  });
}
