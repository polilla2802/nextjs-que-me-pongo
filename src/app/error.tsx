"use client";

import Link from "next/link";
import { Wordmark } from "@/components/brand/wordmark";
import { ErrorFallback } from "@/components/ui/error-fallback";

/** Si falla una página fuera de la app (la portada o un link compartido). */
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-6 px-4 py-10">
      <Link href="/" aria-label="¿Qué me pongo? Inicio" className="self-center">
        <Wordmark className="text-lg" />
      </Link>
      <ErrorFallback error={error} retry={retry} home={{ href: "/", label: "Volver al inicio" }} />
    </main>
  );
}
