import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, UnsecuredJWT, type JWTVerifyGetKey } from "jose";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { parseAllowlist, requireAiUser } from "@/lib/server/auth";
import { ApiError } from "@/lib/server/http";

const PROJECT = "demo-que-me-pongo";
let jwks: JWTVerifyGetKey;
let privateKey: CryptoKey;

beforeAll(async () => {
  const keys = await generateKeyPair("RS256");
  privateKey = keys.privateKey;
  const publicJwk = await exportJWK(keys.publicKey);
  jwks = createLocalJWKSet({ keys: [{ ...publicJwk, kid: "k1", alg: "RS256", use: "sig" }] });
});

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", PROJECT);
  vi.stubEnv("AI_ALLOWED_EMAILS", "Yo@Example.com, otra@example.com");
  vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function sign(
  claims: Record<string, unknown> = {},
  { audience = PROJECT, expiresIn = "1h" }: { audience?: string; expiresIn?: string } = {},
) {
  return new SignJWT({ email: "yo@example.com", email_verified: true, ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(`https://securetoken.google.com/${audience}`)
    .setAudience(audience)
    .setSubject("uid-123")
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(privateKey);
}

function requestWith(token?: string) {
  return new Request("http://localhost/api/ai/garment-analysis", {
    method: "POST",
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

async function expectApiError(promise: Promise<unknown>, status: number, code: string) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ status, code });
}

describe("requireAiUser", () => {
  it("acepta un token válido de un correo permitido (sin importar mayúsculas)", async () => {
    const user = await requireAiUser(requestWith(await sign()), { jwks });
    expect(user).toEqual({ uid: "uid-123", email: "yo@example.com" });
  });

  it("pide iniciar sesión si no hay token", async () => {
    await expectApiError(requireAiUser(requestWith(), { jwks }), 401, "UNAUTHENTICATED");
  });

  it("rechaza tokens vencidos", async () => {
    await expectApiError(requireAiUser(requestWith(await sign({}, { expiresIn: "-1m" })), { jwks }), 401, "INVALID_TOKEN");
  });

  it("rechaza tokens de otro proyecto de Firebase", async () => {
    await expectApiError(
      requireAiUser(requestWith(await sign({}, { audience: "otro-proyecto" })), { jwks }),
      401,
      "INVALID_TOKEN",
    );
  });

  it("rechaza correos fuera de la lista", async () => {
    await expectApiError(requireAiUser(requestWith(await sign({ email: "intruso@example.com" })), { jwks }), 403, "AI_NOT_ALLOWED");
  });

  it("rechaza correos sin verificar", async () => {
    await expectApiError(requireAiUser(requestWith(await sign({ email_verified: false })), { jwks }), 403, "AI_NOT_ALLOWED");
  });

  it("acepta tokens sin firma del emulador solo fuera de producción", async () => {
    const unsigned = new UnsecuredJWT({ email: "yo@example.com", email_verified: true }).setSubject("uid-emu").encode();
    vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099");

    vi.stubEnv("NODE_ENV", "development");
    await expect(requireAiUser(requestWith(unsigned), { jwks })).resolves.toEqual({ uid: "uid-emu", email: "yo@example.com" });

    vi.stubEnv("NODE_ENV", "production");
    await expectApiError(requireAiUser(requestWith(unsigned), { jwks }), 401, "INVALID_TOKEN");
  });
});

describe("parseAllowlist", () => {
  it("normaliza espacios, mayúsculas y entradas vacías", () => {
    expect([...parseAllowlist(" A@x.com,,b@X.com ")]).toEqual(["a@x.com", "b@x.com"]);
    expect(parseAllowlist(undefined).size).toBe(0);
  });
});
