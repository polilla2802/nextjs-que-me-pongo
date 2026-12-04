"use client";

import { createContext, use, useMemo, useState, type ReactNode } from "react";
import type { Formality, GarmentCategory, GarmentType } from "@/lib/schemas/enums";
import type { OutfitItems } from "@/lib/schemas/outfit";
import type { TryOnSource } from "@/lib/schemas/tryon";

/** Lo que se quiere probar: las prendas, para qué ocasión (elige la foto de cuerpo completo) y de dónde viene. */
export type OutfitTryOnRequest = {
  /** Solo se prueban outfits guardados: la imagen queda ligada a este outfit. */
  outfitId: string;
  items: OutfitItems;
  formality: Formality | null;
  title: string;
  source: TryOnSource;
};

/** Un producto de SHEIN con la foto que subió la persona: se prueba solo, sobre su foto de cuerpo completo. */
export type TryOnProduct = {
  listId: string;
  suggestionId: string;
  name: string;
  type: GarmentType;
  category: GarmentCategory;
  photo: { url: string; thumbUrl: string };
};

export type ProductTryOnRequest = {
  product: TryOnProduct;
  formality: Formality | null;
  title: string;
};

export type TryOnRequest = OutfitTryOnRequest | ProductTryOnRequest;

export function isProductTryOn(request: TryOnRequest): request is ProductTryOnRequest {
  return "product" in request;
}

type TryOnValue = {
  request: TryOnRequest | null;
  /** Cambia cada vez que se abre: reinicia la sesión de la cabina. */
  session: number;
  open: (request: TryOnRequest) => void;
  close: () => void;
};

const TryOnContext = createContext<TryOnValue | null>(null);

/** Abre la cabina de prueba desde cualquier parte (La Cabina, outfits guardados, la charola o una lista de SHEIN). */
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
