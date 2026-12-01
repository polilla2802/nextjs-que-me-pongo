"use client";

import { useRouter } from "next/navigation";
import { use, useEffect, type ReactNode } from "react";
import { browser } from "react-dom";
import { PageSkeleton } from "@/components/ui/skeletons";
import { useAuth } from "@/lib/firebase/auth-context";

/**
 * Solo deja pasar con sesión iniciada; si no, regresa a la portada.
 * Se renderiza únicamente en el navegador: en el prerender se muestra
 * el fallback del <Suspense> que lo envuelve.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  use(browser("La sesión de Firebase solo existe en el navegador."));
  const { status } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === "signed-out") router.replace("/");
  }, [status, router]);

  if (status !== "signed-in") return <PageSkeleton />;
  return children;
}
