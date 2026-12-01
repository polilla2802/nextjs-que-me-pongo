import { garmentAnalysisRequestSchema, type GarmentAnalysisResponse } from "@/lib/schemas/api";
import { requireAiUser } from "@/lib/server/auth";
import { analyzeGarmentImage } from "@/lib/server/garment-analysis";
import { handleRoute } from "@/lib/server/http";

export const maxDuration = 60;

/** POST /api/ai/garment-analysis — etiqueta la foto de una prenda con Claude. */
export async function POST(request: Request): Promise<Response> {
  return handleRoute(async () => {
    await requireAiUser(request);
    const input = garmentAnalysisRequestSchema.parse(await request.json());
    const { tags, usage } = await analyzeGarmentImage(input);
    const body: GarmentAnalysisResponse = { tags, model: usage.model };
    return Response.json(body);
  });
}
