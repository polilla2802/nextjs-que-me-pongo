import { declutterRequestSchema, type DeclutterResponse } from "@/lib/schemas/declutter";
import { requireAiUser } from "@/lib/server/auth";
import { reviewDeclutter } from "@/lib/server/declutter";
import { handleRoute } from "@/lib/server/http";

/** Sonnet puede tardar 15–40 s; con un reintento cabe en 2 minutos. */
export const maxDuration = 120;

/** POST /api/ai/declutter — el estilista revisa qué prendas depurar y con qué reemplazarlas. */
export async function POST(request: Request): Promise<Response> {
  return handleRoute(async () => {
    await requireAiUser(request);
    const input = declutterRequestSchema.parse(await request.json());
    const body: DeclutterResponse = await reviewDeclutter(input);
    return Response.json(body);
  });
}
