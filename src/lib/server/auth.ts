import "server-only";
import { createRemoteJWKSet, decodeJwt, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";
import { ApiError } from "./http";

/** Llaves públicas con las que Firebase Auth firma los ID tokens. */
const FIREBASE_JWKS_URL = new URL(
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
);

let remoteJwks: JWTVerifyGetKey | undefined;
function getRemoteJwks(): JWTVerifyGetKey {
  remoteJwks ??= createRemoteJWKSet(FIREBASE_JWKS_URL);
  return remoteJwks;
}

export type AiUser = { uid: string; email: string };

type FirebaseClaims = JWTPayload & { email?: unknown; email_verified?: unknown; auth_time?: unknown };

export function parseAllowlist(raw: string | undefined): Set<string> {
  return new Set(
    (raw ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * Verifica un ID token de Firebase (firma RS256, emisor, audiencia y fechas).
 * Con `allowUnsignedEmulatorTokens` solo lo decodifica: el emulador de Auth no firma tokens.
 */
export async function verifyFirebaseIdToken(
  token: string,
  options: { projectId: string; jwks: JWTVerifyGetKey; allowUnsignedEmulatorTokens?: boolean },
): Promise<FirebaseClaims> {
  if (options.allowUnsignedEmulatorTokens) return decodeJwt(token) as FirebaseClaims;
  const { payload } = await jwtVerify(token, options.jwks, {
    issuer: `https://securetoken.google.com/${options.projectId}`,
    audience: options.projectId,
    algorithms: ["RS256"],
  });
  const claims = payload as FirebaseClaims;
  if (!claims.sub) throw new Error("El token no tiene sub");
  if (typeof claims.auth_time === "number" && claims.auth_time * 1000 > Date.now() + 60_000) {
    throw new Error("auth_time en el futuro");
  }
  return claims;
}

/**
 * Exige `Authorization: Bearer <ID token>` de una cuenta en AI_ALLOWED_EMAILS.
 * Lanza ApiError 401/403 con mensajes listos para el usuario.
 */
export async function requireAiUser(request: Request, deps: { jwks?: JWTVerifyGetKey } = {}): Promise<AiUser> {
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "");
  if (!match) throw new ApiError(401, "UNAUTHENTICATED", "Inicia sesión para usar la IA.");

  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!projectId) throw new ApiError(500, "AI_MISCONFIGURED", "Falta NEXT_PUBLIC_FIREBASE_PROJECT_ID en el servidor.");

  const useEmulator = process.env.NODE_ENV !== "production" && Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST);
  let claims: FirebaseClaims;
  try {
    claims = await verifyFirebaseIdToken(match[1], {
      projectId,
      jwks: deps.jwks ?? getRemoteJwks(),
      allowUnsignedEmulatorTokens: useEmulator,
    });
  } catch {
    throw new ApiError(401, "INVALID_TOKEN", "Tu sesión expiró. Vuelve a iniciar sesión.");
  }

  const email = typeof claims.email === "string" ? claims.email.toLowerCase() : null;
  const allowlist = parseAllowlist(process.env.AI_ALLOWED_EMAILS);
  if (!claims.sub || !email || claims.email_verified !== true || !allowlist.has(email)) {
    throw new ApiError(403, "AI_NOT_ALLOWED", "Tu cuenta no tiene acceso a las funciones de IA.");
  }
  return { uid: claims.sub, email };
}
