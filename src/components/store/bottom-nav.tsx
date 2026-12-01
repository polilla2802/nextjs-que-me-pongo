"use client";

import { Layers, Shirt, ShoppingBag, Sparkles, User, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui/cn";
import { APP_NAV, type AppSection } from "@/lib/store/nav";

const ICONS: Record<AppSection, LucideIcon> = {
  closet: Shirt,
  cabina: Sparkles,
  outfits: Layers,
  shein: ShoppingBag,
  perfil: User,
};

function Bar({ activeHref }: { activeHref: string | null }) {
  return (
    <nav
      aria-label="Secciones"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper md:hidden"
    >
      <ul className="grid grid-cols-5">
        {APP_NAV.map((item) => {
          const Icon = ICONS[item.section];
          const active = activeHref === item.href;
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

/** Barra inferior solo en celular. */
export function BottomNav() {
  const pathname = usePathname();
  const active = APP_NAV.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));
  return <Bar activeHref={active?.href ?? null} />;
}

export function BottomNavFallback() {
  return <Bar activeHref={null} />;
}
