"use client";

import { Search } from "lucide-react";
import Form from "next/form";
import { useSearchParams } from "next/navigation";

const INPUT = "h-11 min-w-0 flex-1 border-y border-l border-ink bg-paper px-4 text-sm placeholder:text-muted focus:outline-none";
const BUTTON = "flex h-11 w-12 items-center justify-center bg-ink text-paper";

/** Búsqueda del clóset: navega a /closet?q=… sin recargar la página. */
export function HeaderSearch() {
  const searchParams = useSearchParams();
  const query = searchParams.get("q") ?? "";
  return (
    <Form action="/closet" role="search" className="flex w-full max-w-xl">
      <input
        // Si la búsqueda cambia desde otro lado (p. ej. quitando el chip), el campo se actualiza.
        key={query}
        name="q"
        type="search"
        defaultValue={query}
        placeholder="Buscar en mi clóset"
        aria-label="Buscar en mi clóset"
        className={INPUT}
      />
      <button type="submit" aria-label="Buscar" className={BUTTON}>
        <Search className="size-5" />
      </button>
    </Form>
  );
}

export function HeaderSearchFallback() {
  return (
    <div className="flex w-full max-w-xl" aria-hidden>
      <div className={`${INPUT} flex items-center text-muted`}>Buscar en mi clóset</div>
      <div className={BUTTON}>
        <Search className="size-5" />
      </div>
    </div>
  );
}
