import { Sparkles } from "lucide-react";
import Link from "next/link";

/** Banner promocional de la tienda que lleva a La Cabina. */
export function PromoBanner() {
  return (
    <Link
      href="/cabina"
      className="group relative flex items-center justify-between gap-4 overflow-hidden bg-[linear-gradient(110deg,#1b2a52_0%,#3a4f9a_45%,#6c8fd6_100%)] px-5 py-4 text-paper md:px-8 md:py-5"
    >
      <span
        aria-hidden
        className="absolute -right-6 top-1/2 h-24 w-40 -translate-y-1/2 rounded-full bg-neon/30 blur-2xl transition-opacity group-hover:opacity-80"
      />
      <span className="relative flex flex-col">
        <span className="flex items-center gap-2 font-display text-lg font-extrabold uppercase italic tracking-wider md:text-2xl">
          <Sparkles className="size-5 text-neon" /> La Cabina
        </span>
        <span className="text-sm text-paper/85 md:text-base">¿Qué me pongo hoy? Elige la ocasión y te arma el outfit.</span>
      </span>
      <span className="relative shrink-0 bg-paper px-4 py-2 text-xs font-bold uppercase tracking-wide text-ink">Entrar</span>
    </Link>
  );
}
