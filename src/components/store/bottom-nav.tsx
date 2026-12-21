"use client";

import { Layers, Recycle, Shirt, ShoppingBag, Sparkles, User, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui/cn";
import { activeSection, APP_NAV, type AppSection } from "@/lib/store/nav";

const ICONS: Record<AppSection, LucideIcon> = {
  closet: Shirt,
  cabina: Sparkles,
  outfits: Layers,
  depurar: Recycle,
  shein: ShoppingBag,
  perfil: User,
};

function Bar({ active: activeKey }: { active: AppSection | null }) {
  return (
    <nav
      aria-label="Secciones"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper lg:hidden"
    >
      <ul className="grid grid-cols-6">
        {APP_NAV.map((item) => {
          const Icon = ICONS[item.section];
          const active = activeKey === item.section;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-col items-center gap-0.5 py-2 text-[11px]",
                  active ? "font-semibold text-ink" : "text-muted",
                )}
              >
                <Icon className={cn("size-5", item.section === "cabina" && active && "text-accent")} strokeWidth={active ? 2.2 : 1.6} />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Barra inferior en celular y tablet; en escritorio las secciones van en el header (SectionNav). */
export function BottomNav() {
  return <Bar active={activeSection(usePathname())} />;
}

export function BottomNavFallback() {
  return <Bar active={null} />;
}
