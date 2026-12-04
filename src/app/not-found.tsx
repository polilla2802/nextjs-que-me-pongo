import type { Metadata } from "next";
import Link from "next/link";
import { Wordmark } from "@/components/brand/wordmark";
import { buttonClasses } from "@/components/ui/button";

export const metadata: Metadata = { title: "Página no encontrada" };

/** Cualquier dirección que no existe en la app. */
export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-6 px-4 py-10">
      <Link href="/" aria-label="¿Qué me pongo? Inicio" className="self-center">
        <Wordmark className="text-lg" />
      </Link>
      <div className="flex flex-col items-center gap-3 border border-dashed border-line px-6 py-16 text-center">
        <p className="font-display text-5xl font-extrabold leading-none text-accent">404</p>
        <h1 className="font-display text-lg font-bold uppercase tracking-wide">No encontramos esta página</h1>
        <p className="max-w-md text-sm text-muted">Puede que el link esté mal escrito o que la página ya no exista.</p>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          <Link href="/closet" className={buttonClasses()}>
            Ir a mi clóset
          </Link>
          <Link href="/" className={buttonClasses({ variant: "secondary" })}>
            Volver al inicio
          </Link>
        </div>
      </div>
    </main>
  );
}
