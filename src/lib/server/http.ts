import "server-only";
import { ZodError } from "zod";
import type { ApiErrorBody, ApiErrorCode } from "@/lib/schemas/api";

/** Error con código y mensaje listos para mostrar al usuario. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function jsonError(status: number, code: ApiErrorCode, message: string): Response {
  const body: ApiErrorBody = { error: { code, message } };
  return Response.json(body, { status });
}

/** Ejecuta un Route Handler y convierte cualquier error en una respuesta JSON uniforme. */
export async function handleRoute(handler: () => Promise<Response>): Promise<Response> {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof ApiError) return jsonError(error.status, error.code, error.message);
    if (error instanceof ZodError) {
      return jsonError(400, "BAD_REQUEST", error.issues[0]?.message ?? "Solicitud inválida");
    }
    if (error instanceof SyntaxError) return jsonError(400, "BAD_REQUEST", "El cuerpo debe ser JSON válido");
    console.error("[api] error inesperado", error);
    return jsonError(500, "INTERNAL", "Algo salió mal. Intenta de nuevo.");
  }
}
