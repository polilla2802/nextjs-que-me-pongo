"use client";

import { useCallback, useSyncExternalStore } from "react";
import { z } from "zod";
import { DATE_KEY_PATTERN } from "@/lib/dates";
import { storedDeclutterSchema, type StoredDeclutter } from "@/lib/schemas/declutter";

/**
 * Depuración guardada en este navegador (por usuario): la última revisión del estilista, para no volver a pagarla
 * al regresar, y las prendas que elegiste conservar (con el día), para no sugerirlas otra vez por un tiempo.
 */

type DeclutterStore = { report: StoredDeclutter | null; kept: Record<string, string> };

const EMPTY: DeclutterStore = { report: null, kept: {} };
const keptSchema = z.record(z.string(), z.string().regex(DATE_KEY_PATTERN));
const listeners = new Set<() => void>();
let cache: { key: string; raw: string | null; value: DeclutterStore } | null = null;

function storageKey(uid: string): string {
  return `qmp:depurar:${uid}`;
}

function read(key: string): DeclutterStore {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    // Sin acceso a localStorage: no hay nada guardado.
  }
  if (cache?.key === key && cache.raw === raw) return cache.value;
  let value = EMPTY;
  if (raw) {
    try {
      const data = JSON.parse(raw) as { report?: unknown; kept?: unknown };
      const report = storedDeclutterSchema.safeParse(data.report);
      const kept = keptSchema.safeParse(data.kept);
      value = { report: report.success ? report.data : null, kept: kept.success ? kept.data : {} };
    } catch {
      value = EMPTY;
    }
  }
  cache = { key, raw, value };
  return value;
}

function write(key: string, value: DeclutterStore): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Sin espacio o sin permiso: se pierde al recargar, nada más.
  }
  for (const listener of listeners) listener();
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useDeclutterStore(uid: string) {
  const key = storageKey(uid);
  const value = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => EMPTY,
  );
  const update = useCallback((change: (current: DeclutterStore) => DeclutterStore) => write(key, change(read(key))), [key]);
  const saveReport = useCallback((report: StoredDeclutter | null) => update((current) => ({ ...current, report })), [update]);
  const keep = useCallback(
    (garmentId: string, day: string) => update((current) => ({ ...current, kept: { ...current.kept, [garmentId]: day } })),
    [update],
  );
  return { report: value.report, kept: value.kept, saveReport, keep };
}
