import { shoppingRequestSchema, type ShoppingResponse } from "@/lib/schemas/shopping";
import { requireAiUser } from "@/lib/server/auth";
import { handleRoute } from "@/lib/server/http";
import { suggestShopping } from "@/lib/server/shopping";

/** Sonnet puede tardar 15–40 s; con un reintento cabe en 2 minutos. */
export const maxDuration = 120;

/** POST /api/ai/shopping — qué comprar en SHEIN: prendas con talla, precio estimado y búsqueda. */
export async function POST(request: Request): Promise<Response> {
  return handleRoute(async () => {
    await requireAiUser(request);
    const input = shoppingRequestSchema.parse(await request.json());
    const body: ShoppingResponse = await suggestShopping(input);
    return Response.json(body);
  });
}
