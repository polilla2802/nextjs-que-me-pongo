"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/components/ui/cn";
import { CATEGORY_NAV, isCategoryActive } from "@/lib/store/nav";

function NavList({ isActive }: { isActive: (href: string) => boolean }) {
  return (
    <nav aria-label="Categorías" className="mx-auto max-w-7xl">
      <ul className="no-scrollbar flex gap-1 overflow-x-auto px-2 md:gap-2">
        {CATEGORY_NAV.map((item) => {
          const active = isActive(item.href);
          return (
            <li key={item.href} className="shrink-0">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "block border-b-2 px-2.5 py-2.5 text-sm whitespace-nowrap transition-colors md:text-[15px]",
                  active ? "border-ink font-semibold" : "border-transparent text-ink/80 hover:text-ink",
                )}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function CategoryNav() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  return <NavList isActive={(href) => isCategoryActive(href, pathname, search)} />;
}

export function CategoryNavFallback() {
  return <NavList isActive={() => false} />;
}
