import Link from "next/link";
import { Suspense } from "react";
import { Wordmark } from "@/components/brand/wordmark";
import { CategoryNav, CategoryNavFallback } from "./category-nav";
import { HeaderActions } from "./header-actions";
import { HeaderSearch, HeaderSearchFallback } from "./header-search";

/** Header estilo tienda: logo, búsqueda, iconos y barra de categorías. */
export function StoreHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 pt-3 md:gap-6 md:py-4">
        <Link href="/closet" className="shrink-0" aria-label="Ir a mi clóset">
          <Wordmark className="text-[15px] min-[380px]:text-base md:text-2xl" />
        </Link>
        <div className="hidden flex-1 justify-center md:flex">
          <Suspense fallback={<HeaderSearchFallback />}>
            <HeaderSearch />
          </Suspense>
        </div>
        <HeaderActions />
      </div>
      <div className="px-4 py-3 md:hidden">
        <Suspense fallback={<HeaderSearchFallback />}>
          <HeaderSearch />
        </Suspense>
      </div>
      <Suspense fallback={<CategoryNavFallback />}>
        <CategoryNav />
      </Suspense>
    </header>
  );
}
