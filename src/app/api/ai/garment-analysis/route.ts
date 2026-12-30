import { garmentAnalysisRequestSchema, type GarmentAnalysisResponse } from "@/lib/schemas/api";
import { requireAiUser } from "@/lib/server/auth";
import { analyzeGarmentImages } from "@/lib/server/garment-analysis";
import { handleRoute } from "@/lib/server/http";

export const maxDuration = 60;

/** POST /api/ai/garment-analysis — etiqueta una prenda con Claude viendo todas sus fotos. */
export async function POST(request: Request): Promise<Response> {
  return handleRoute(async () => {
    await requireAiUser(request);
    const input = garmentAnalysisRequestSchema.parse(await request.json());
    const { tags, usage } = await analyzeGarmentImages(input);
    const body: GarmentAnalysisResponse = { tags, model: usage.model };
    return Response.json(body);
  });
}
