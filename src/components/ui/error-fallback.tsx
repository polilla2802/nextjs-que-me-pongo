"use client";

import { RotateCcw, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button, buttonClasses } from "./button";

type Props = {
  /** Lo que se lanzó: de un componente de servidor llega como Error con `digest`; del navegador, tal cual. */
  error: unknown;
  /** Vuelve a pedir y a dibujar la parte que falló. */
  retry: () => void;
  /** El camino de regreso (segundo botón). */
  home: { href: string; label: string };
};

/** El código con el que el servidor registró el error (en producción el mensaje no llega al navegador). */
function errorDigest(error: unknown): string | null {
  if (!(error instanceof Error) || !("digest" in error)) return null;
  return typeof error.digest === "string" ? error.digest : null;
}

/** Lo que se ve cuando una página falla al dibujarse: el aviso, "Intentar de nuevo" y un camino de regreso. */
export function ErrorFallback({ error, retry, home }: Props) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = errorDigest(error);

  return (
    <div role="alert" className="flex flex-col items-center gap-3 border border-dashed border-line px-6 py-16 text-center">
      <TriangleAlert className="size-10 text-danger" strokeWidth={1.4} aria-hidden />
      <h1 className="font-display text-lg font-bold uppercase tracking-wide">Algo salió mal</h1>
      <p className="max-w-md text-sm text-muted">
        No pudimos mostrar esta página. Tus prendas, outfits y fotos están a salvo: intenta de nuevo y, si sigue
        fallando, recarga la página.
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <Button onClick={() => retry()}>
          <RotateCcw className="size-4" /> Intentar de nuevo
        </Button>
        <Link href={home.href} className={buttonClasses({ variant: "secondary" })}>
          {home.label}
        </Link>
      </div>
      {digest && <p className="mt-2 font-mono text-[11px] text-muted">Código del error: {digest}</p>}
    </div>
  );
}
