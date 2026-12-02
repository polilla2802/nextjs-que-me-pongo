import { tryOnStatusRequestSchema, type TryOnStatusResponse } from "@/lib/schemas/tryon";
import { requireAiUser } from "@/lib/server/auth";
import { checkTryOnStep } from "@/lib/server/fashn";
import { handleRoute } from "@/lib/server/http";

export const maxDuration = 30;

/** POST /api/ai/try-on/status — estado de una prenda en FASHN; al terminar trae la imagen y los créditos. */
export async function POST(request: Request): Promise<Response> {
  return handleRoute(async () => {
    const user = await requireAiUser(request);
    const input = tryOnStatusRequestSchema.parse(await request.json());
    const body: TryOnStatusResponse = await checkTryOnStep(input, user.uid);
    return Response.json(body);
  });
}
