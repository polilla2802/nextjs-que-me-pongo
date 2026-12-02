"use client";

import { createContext, use, useMemo, useState, type ReactNode } from "react";
import type { Formality } from "@/lib/schemas/enums";
import type { OutfitItems } from "@/lib/schemas/outfit";
import type { TryOnSource } from "@/lib/schemas/tryon";

/** Lo que se quiere probar: las prendas, para qué ocasión (elige la foto de cuerpo completo) y de dónde viene. */
export type TryOnRequest = {
  /** Solo se prueban outfits guardados: la imagen queda ligada a este outfit. */
  outfitId: string;
  items: OutfitItems;
  formality: Formality | null;
  title: string;
  source: TryOnSource;
};

type TryOnValue = {
  request: TryOnRequest | null;
  /** Cambia cada vez que se abre: reinicia la sesión de la cabina. */
  session: number;
  open: (request: TryOnRequest) => void;
  close: () => void;
};

const TryOnContext = createContext<TryOnValue | null>(null);

/** Abre la cabina de prueba desde cualquier parte (La Cabina, outfits guardados o la charola). */
export function TryOnProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ request: TryOnRequest | null; session: number }>({ request: null, session: 0 });
  const value = useMemo<TryOnValue>(
    () => ({
      request: state.request,
      session: state.session,
      open: (request) => setState((current) => ({ request, session: current.session + 1 })),
      close: () => setState((current) => ({ ...current, request: null })),
    }),
    [state],
  );
  return <TryOnContext value={value}>{children}</TryOnContext>;
}

export function useTryOn(): TryOnValue {
  const value = use(TryOnContext);
  if (!value) throw new Error("useTryOn debe usarse dentro de <TryOnProvider>");
  return value;
}
