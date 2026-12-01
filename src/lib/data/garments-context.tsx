"use client";

import { onSnapshot } from "firebase/firestore";
import { createContext, use, useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/firebase/auth-context";
import { parseGarment, type Garment } from "@/lib/schemas/garment";
import { garmentsCol } from "./garments";

export type GarmentsState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; garments: Garment[]; byId: ReadonlyMap<string, Garment> };

const IDLE: GarmentsState = { status: "idle" };
const LOADING: GarmentsState = { status: "loading" };

const GarmentsContext = createContext<GarmentsState>(IDLE);

/**
 * Todas las prendas del usuario, en tiempo real (incluye archivadas).
 * Vive arriba del header para que los contadores (favoritas, charola) las vean.
 */
export function GarmentsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [snapshot, setSnapshot] = useState<{ uid: string; state: GarmentsState } | null>(null);

  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      garmentsCol(uid),
      (result) => {
        const garments: Garment[] = [];
        for (const item of result.docs) {
          // "estimate" da una fecha provisional a las prendas que aún se están guardando.
          const garment = parseGarment(item.id, item.data({ serverTimestamps: "estimate" }));
          if (garment) garments.push(garment);
        }
        setSnapshot({ uid, state: { status: "ready", garments, byId: new Map(garments.map((g) => [g.id, g])) } });
      },
      (error) => {
        setSnapshot({
          uid,
          state: {
            status: "error",
            message:
              error.code === "permission-denied"
                ? "No tienes permiso para leer tus prendas. Revisa las reglas de Firestore."
                : "No se pudieron cargar tus prendas. Revisa tu conexión.",
          },
        });
      },
    );
  }, [uid]);

  const state = !uid ? IDLE : snapshot?.uid === uid ? snapshot.state : LOADING;
  return <GarmentsContext value={state}>{children}</GarmentsContext>;
}

export function useGarments(): GarmentsState {
  return use(GarmentsContext);
}
