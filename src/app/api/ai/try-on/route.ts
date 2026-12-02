import { tryOnStepRequestSchema, type TryOnStepResponse } from "@/lib/schemas/tryon";
import { requireAiUser } from "@/lib/server/auth";
import { runTryOnStep } from "@/lib/server/fashn";
import { handleRoute } from "@/lib/server/http";

/** FASHN tarda de 20 a 60 s por prenda; cada llamada pone una sola prenda. */
export const maxDuration = 150;

/** POST /api/ai/try-on — un paso del probador: pone una prenda sobre la foto (FASHN). */
export async function POST(request: Request): Promise<Response> {
  return handleRoute(async () => {
    const user = await requireAiUser(request);
    const input = tryOnStepRequestSchema.parse(await request.json());
    const body: TryOnStepResponse = await runTryOnStep(input, user.uid);
    return Response.json(body);
  });
}
