import { garmentReviewRequestSchema, type GarmentReviewResponse } from "@/lib/schemas/api";
import { requireAiUser } from "@/lib/server/auth";
import { reviewGarment } from "@/lib/server/garment-review";
import { handleRoute } from "@/lib/server/http";

/** Sonnet tarda de 10 a 30 s; con un reintento cabe en 2 minutos. */
export const maxDuration = 120;

/** POST /api/ai/garment-review — el estilista califica una prenda con las reglas de moda y propone outfits con ella. */
export async function POST(request: Request): Promise<Response> {
  return handleRoute(async () => {
    await requireAiUser(request);
    const input = garmentReviewRequestSchema.parse(await request.json());
    const body: GarmentReviewResponse = await reviewGarment(input);
    return Response.json(body);
  });
}
