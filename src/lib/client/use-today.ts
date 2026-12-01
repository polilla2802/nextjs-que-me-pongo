"use client";

import { useSyncExternalStore } from "react";
import { localDateKey } from "@/lib/dates";

function subscribe(onChange: () => void): () => void {
  // Revisa cada minuto y al volver a la pestaña, para cambiar de día a medianoche.
  const timer = window.setInterval(onChange, 60_000);
  document.addEventListener("visibilitychange", onChange);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onChange);
  };
}

/** Fecha de hoy "AAAA-MM-DD" en hora local; "" durante el prerender. */
export function useToday(): string {
  return useSyncExternalStore(
    subscribe,
    () => localDateKey(new Date()),
    () => "",
  );
}
