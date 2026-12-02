import { tryOnStepRequestSchema, type TryOnStartResponse } from "@/lib/schemas/tryon";
import { requireAiUser } from "@/lib/server/auth";
import { startTryOnStep } from "@/lib/server/fashn";
import { handleRoute } from "@/lib/server/http";

/** Solo descarga las fotos e inicia el trabajo en FASHN; la imagen se pide después en /status. */
export const maxDuration = 60;

/** POST /api/ai/try-on — inicia una prenda del probador y devuelve el id del trabajo en FASHN. */
export async function POST(request: Request): Promise<Response> {
  return handleRoute(async () => {
    const user = await requireAiUser(request);
    const input = tryOnStepRequestSchema.parse(await request.json());
    const body: TryOnStartResponse = await startTryOnStep(input, user.uid);
    return Response.json(body);
  });
}
