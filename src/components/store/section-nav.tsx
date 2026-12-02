"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui/cn";
import { activeSection, APP_NAV, type AppSection } from "@/lib/store/nav";

function Tabs({ active }: { active: AppSection | null }) {
  return (
    <nav aria-label="Secciones" className="hidden shrink-0 lg:block">
      <ul className="flex items-center">
        {APP_NAV.map((item) => {
          const current = active === item.section;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "relative block px-2 py-2 text-[13px] font-bold uppercase tracking-wider transition-colors xl:px-3",
                  "after:absolute after:inset-x-2 after:-bottom-0.5 after:h-0.5 after:transition-colors xl:after:inset-x-3",
                  current
                    ? item.section === "cabina"
                      ? "text-accent after:bg-accent"
                      : "text-ink after:bg-ink"
                    : "text-ink/55 after:bg-transparent hover:text-ink",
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

/**
 * Secciones de la app como pestañas del header, al estilo de las de SHEIN junto al logo.
 * Solo en escritorio (desde 1024 px); en celular y tablet están en la barra inferior.
 */
export function SectionNav() {
  return <Tabs active={activeSection(usePathname())} />;
}

export function SectionNavFallback() {
  return <Tabs active={null} />;
}
