"use client";

import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AiRequestError, requestEmbedding } from "@/lib/client/ai-fetch";
import { decodeEmbedding, embeddingIsCurrent } from "@/lib/embeddings";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import type { Garment } from "@/lib/schemas/garment";
import { saveGarmentEmbedding } from "./garments";
import { useGarments } from "./garments-context";

export type EmbeddingsStatus = "loading" | "syncing" | "ready" | "unavailable";
export type TextEmbedding = { vector: Float32Array; query: string };

type EmbeddingsValue = {
  status: EmbeddingsStatus;
  /** Prendas activas con huella al día, de cuántas. */
  ready: number;
  total: number;
  /** Por qué no se pudieron calcular (p. ej. la cuenta no tiene IA). */
  message: string | null;
  /** Huellas listas, por id de prenda (normalizadas). */
  vectors: ReadonlyMap<string, Float32Array>;
  /** Huella de una búsqueda en español (el servidor la traduce al inglés); se recuerdan las de la sesión. */
  embedText: (text: string) => Promise<TextEmbedding>;
};

const NO_GARMENTS: Garment[] = [];
/** Errores que no se arreglan con otra prenda: se deja de calcular en esta sesión (sin insistirle al servidor). */
const BLOCKING_CODES = new Set(["AI_NOT_ALLOWED", "AI_MISCONFIGURED", "UNAUTHENTICATED", "INVALID_TOKEN", "AI_UNAVAILABLE", "AI_BUSY", "NETWORK", "INTERNAL"]);

const EmbeddingsContext = createContext<EmbeddingsValue | null>(null);

/**
 * Huellas de estilo (FashionSigLIP) del clóset. Las que faltan se calculan solas en segundo plano, de una
 * en una: al subir una prenda, al cambiar su foto principal o para las que ya estaban antes de esta función.
 */
export function EmbeddingsProvider({ children }: { children: ReactNode }) {
  const user = useCurrentUser();
  const garmentsState = useGarments();
  const garments = garmentsState.status === "ready" ? garmentsState.garments : NO_GARMENTS;
  const [blocked, setBlocked] = useState<string | null>(null);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const [tick, setTick] = useState(0);
  const inFlight = useRef<string | null>(null);
  const textCache = useRef(new Map<string, Promise<TextEmbedding>>());

  const active = useMemo(() => garments.filter((garment) => !garment.archived), [garments]);
  const missing = useMemo(() => active.filter((garment) => !embeddingIsCurrent(garment.embedding, garment.photos[0]?.id)), [active]);
  const pending = useMemo(() => missing.filter((garment) => !failed.has(garment.id)), [missing, failed]);
  const vectors = useMemo(() => {
    const map = new Map<string, Float32Array>();
    for (const garment of garments) {
      if (!garment.embedding || !embeddingIsCurrent(garment.embedding, garment.photos[0]?.id)) continue;
      const vector = decodeEmbedding(garment.embedding.vector);
      if (vector) map.set(garment.id, vector);
    }
    return map;
  }, [garments]);

  useEffect(() => {
    if (blocked || inFlight.current || garmentsState.status !== "ready") return;
    const next = pending[0];
    const photo = next?.photos[0];
    if (!next || !photo) return;
    inFlight.current = next.id;
    void (async () => {
      try {
        // Solo la foto principal, como el resto de la IA (la galería es para la persona).
        const { version, vector } = await requestEmbedding({ kind: "image", url: photo.url });
        await saveGarmentEmbedding(user.uid, next.id, { version, photoId: photo.id, vector });
      } catch (error) {
        if (error instanceof AiRequestError && BLOCKING_CODES.has(error.code)) setBlocked(error.message);
        else setFailed((set) => new Set(set).add(next.id));
      } finally {
        inFlight.current = null;
        // Por si la prenda falló o el cambio en Firestore llegó antes de terminar: que revise la siguiente.
        setTick((value) => value + 1);
      }
    })();
  }, [pending, blocked, garmentsState.status, user.uid, tick]);

  const embedText = useCallback((text: string) => {
    const key = text.trim().toLowerCase().replace(/\s+/g, " ");
    const cached = textCache.current.get(key);
    if (cached) return cached;
    const promise = requestEmbedding({ kind: "text", text: text.trim() }).then((response) => {
      const vector = decodeEmbedding(response.vector);
      if (!vector) throw new Error("La huella de la búsqueda llegó dañada.");
      return { vector, query: response.query ?? text.trim() };
    });
    textCache.current.set(key, promise);
    promise.catch(() => textCache.current.delete(key));
    return promise;
  }, []);

  const status: EmbeddingsStatus = blocked
    ? "unavailable"
    : garmentsState.status !== "ready"
      ? "loading"
      : pending.length
        ? "syncing"
        : "ready";

  const value = useMemo<EmbeddingsValue>(
    () => ({ status, ready: active.length - missing.length, total: active.length, message: blocked, vectors, embedText }),
    [status, active.length, missing.length, blocked, vectors, embedText],
  );

  return <EmbeddingsContext value={value}>{children}</EmbeddingsContext>;
}

export function useEmbeddings(): EmbeddingsValue {
  const value = use(EmbeddingsContext);
  if (!value) throw new Error("useEmbeddings debe usarse dentro de <EmbeddingsProvider>");
  return value;
}
