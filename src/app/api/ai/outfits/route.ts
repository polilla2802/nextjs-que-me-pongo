import { outfitsRequestSchema, type OutfitsResponse } from "@/lib/schemas/api";
import { requireAiUser } from "@/lib/server/auth";
import { handleRoute } from "@/lib/server/http";
import { suggestOutfits } from "@/lib/server/outfits";

/** Sonnet puede tardar 15–40 s; con un reintento cabe en 2 minutos. */
export const maxDuration = 120;

/** POST /api/ai/outfits — La Cabina: arma hasta 3 outfits con la ropa de la persona. */
export async function POST(request: Request): Promise<Response> {
  return handleRoute(async () => {
    await requireAiUser(request);
    const input = outfitsRequestSchema.parse(await request.json());
    const body: OutfitsResponse = await suggestOutfits(input);
    return Response.json(body);
  });
}
