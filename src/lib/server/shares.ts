import "server-only";
import { cache } from "react";
import { parseShare, SHARE_ID_PATTERN, type Share } from "@/lib/schemas/share";
import { decodeFirestoreFields } from "./firestore-rest";

export type ShareResult = { status: "found"; share: Share } | { status: "missing" } | { status: "error" };

const usingEmulators = process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true";

/**
 * Lee un link compartido con la API REST de Firestore, sin sesión: las reglas solo dejan leer `shares/{id}`
 * conociendo su id. Sin la llave del navegador (puede estar restringida a su dominio) y sin caché, para que
 * "Dejar de compartir" funcione al momento. Con `cache` de React, los metadatos y la página hacen una sola consulta.
 */
export const getShare = cache(async (id: string): Promise<ShareResult> => {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!SHARE_ID_PATTERN.test(id) || !projectId) return { status: "missing" };
  const origin = usingEmulators ? "http://127.0.0.1:8080" : "https://firestore.googleapis.com";
  const url = `${origin}/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/shares/${id}`;

  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
  } catch {
    return { status: "error" };
  }
  // 404: no existe (o se dejó de compartir); 403: las reglas no lo dejan leer.
  if (response.status === 404 || response.status === 403) return { status: "missing" };
  if (!response.ok) return { status: "error" };

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { status: "error" };
  }
  const share = parseShare(id, decodeFirestoreFields((body as { fields?: unknown } | null)?.fields), {
    bucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    allowEmulator: usingEmulators,
  });
  return share ? { status: "found", share } : { status: "missing" };
});
