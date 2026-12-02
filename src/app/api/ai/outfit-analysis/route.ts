import { outfitReviewRequestSchema, type OutfitReviewResponse } from "@/lib/schemas/api";
import { requireAiUser } from "@/lib/server/auth";
import { handleRoute } from "@/lib/server/http";
import { reviewOutfit } from "@/lib/server/outfit-review";

/** Sonnet tarda de 10 a 30 s; con un reintento cabe en 2 minutos. */
export const maxDuration = 120;

/** POST /api/ai/outfit-analysis — el estilista califica un outfit con las reglas de moda y explica por qué. */
export async function POST(request: Request): Promise<Response> {
  return handleRoute(async () => {
    await requireAiUser(request);
    const input = outfitReviewRequestSchema.parse(await request.json());
    const body: OutfitReviewResponse = await reviewOutfit(input);
    return Response.json(body);
  });
}
