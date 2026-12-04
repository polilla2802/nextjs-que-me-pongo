"use client";

import "./globals.css";
import Link from "next/link";
import { Wordmark } from "@/components/brand/wordmark";
import { ErrorFallback } from "@/components/ui/error-fallback";
import { geistMono, geistSans, montserrat, playfair } from "./fonts";

/**
 * Si falla el layout raíz: reemplaza todo el documento, así que trae su propio <html>, los estilos
 * globales y las fuentes (no hereda nada del layout).
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html
      lang="es-MX"
      className={`${geistSans.variable} ${geistMono.variable} ${montserrat.variable} ${playfair.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <title>Algo salió mal · ¿Qué me pongo?</title>
        <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-6 px-4 py-10">
          <Link href="/" aria-label="¿Qué me pongo? Inicio" className="self-center">
            <Wordmark className="text-lg" />
          </Link>
          <ErrorFallback error={error} retry={retry} home={{ href: "/", label: "Volver al inicio" }} />
        </main>
      </body>
    </html>
  );
}
