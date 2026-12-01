import { Heart, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Wordmark } from "@/components/brand/wordmark";
import { CategoryNav, CategoryNavFallback } from "./category-nav";
import { HeaderSearch, HeaderSearchFallback } from "./header-search";
import { UserMenu } from "./user-menu";

/** Header estilo tienda: logo, búsqueda, iconos y barra de categorías. */
export function StoreHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center gap-6 px-4 pt-3 md:py-4">
        <Link href="/closet" className="shrink-0" aria-label="Ir a mi clóset">
          <Wordmark className="text-base md:text-2xl" />
        </Link>
        <div className="hidden flex-1 justify-center md:flex">
          <Suspense fallback={<HeaderSearchFallback />}>
            <HeaderSearch />
          </Suspense>
        </div>
        <nav aria-label="Atajos" className="ml-auto flex items-center gap-4">
          <Link href="/closet?estado=favoritas" aria-label="Favoritas" className="hover:text-accent">
            <Heart className="size-6" strokeWidth={1.6} />
          </Link>
          <Link href="/cabina" aria-label="Charola del outfit" className="hover:text-accent">
            <ShoppingBag className="size-6" strokeWidth={1.6} />
          </Link>
          <UserMenu />
        </nav>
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
