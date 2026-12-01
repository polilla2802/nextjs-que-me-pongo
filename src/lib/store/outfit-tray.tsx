"use client";

import { createContext, use, useCallback, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useGarments } from "@/lib/data/garments-context";
import { useAuth } from "@/lib/firebase/auth-context";
import type { Garment } from "@/lib/schemas/garment";
import {
  EMPTY_OUTFIT,
  outfitContains,
  outfitGarmentIds,
  parseOutfitItems,
  placeInOutfit,
  pruneOutfit,
  removeFromOutfit,
  type OutfitItems,
} from "@/lib/schemas/outfit";

// ── Charola guardada en localStorage (por usuario), compartida entre pestañas ──

const listeners = new Set<() => void>();
let cache: { key: string; raw: string | null; items: OutfitItems } | null = null;

function storageKey(uid: string): string {
  return `qmp:charola:${uid}`;
}

function readTray(key: string): OutfitItems {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    // Sin acceso a localStorage: la charola queda vacía.
  }
  if (cache?.key === key && cache.raw === raw) return cache.items;
  let items = EMPTY_OUTFIT;
  if (raw) {
    try {
      items = parseOutfitItems(JSON.parse(raw));
    } catch {
      items = EMPTY_OUTFIT;
    }
  }
  cache = { key, raw, items };
  return items;
}

function writeTray(key: string, items: OutfitItems): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Sin espacio o sin permiso: no hay nada más que hacer.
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

// ── Contexto ────────────────────────────────────────────────────────────────

type OutfitTrayValue = {
  /** Prendas en la charola (sin las borradas o archivadas). */
  items: OutfitItems;
  ids: string[];
  has: (id: string) => boolean;
  toggle: (garment: Garment) => void;
  remove: (id: string) => void;
  replace: (items: OutfitItems) => void;
  clear: () => void;
  open: boolean;
  setOpen: (open: boolean) => void;
};

const OutfitTrayContext = createContext<OutfitTrayValue | null>(null);

/** La charola del outfit: el "carrito" donde se juntan prendas para armar un outfit. */
export function OutfitTrayProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const key = user ? storageKey(user.uid) : null;
  const stored = useSyncExternalStore(
    subscribe,
    () => (key ? readTray(key) : EMPTY_OUTFIT),
    () => EMPTY_OUTFIT,
  );
  const garments = useGarments();
  const [open, setOpen] = useState(false);

  const items = useMemo(() => {
    if (garments.status !== "ready") return stored;
    return pruneOutfit(stored, (id) => {
      const garment = garments.byId.get(id);
      return Boolean(garment && !garment.archived);
    });
  }, [stored, garments]);

  const update = useCallback(
    (change: (current: OutfitItems) => OutfitItems) => {
      if (key) writeTray(key, change(readTray(key)));
    },
    [key],
  );

  const value = useMemo<OutfitTrayValue>(() => {
    const ids = outfitGarmentIds(items);
    return {
      items,
      ids,
      has: (id) => ids.includes(id),
      toggle: (garment) =>
        update((current) => (outfitContains(current, garment.id) ? removeFromOutfit(current, garment.id) : placeInOutfit(current, garment))),
      remove: (id) => update((current) => removeFromOutfit(current, id)),
      replace: (next) => update(() => next),
      clear: () => update(() => EMPTY_OUTFIT),
      open,
      setOpen,
    };
  }, [items, update, open]);

  return <OutfitTrayContext value={value}>{children}</OutfitTrayContext>;
}

export function useOutfitTray(): OutfitTrayValue {
  const value = use(OutfitTrayContext);
  if (!value) throw new Error("useOutfitTray debe usarse dentro de <OutfitTrayProvider>");
  return value;
}
