"use client";

import { Heart, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useGarments } from "@/lib/data/garments-context";
import { useOutfitTray } from "@/lib/store/outfit-tray";
import { UserMenu } from "./user-menu";

function CountBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span
      aria-hidden
      className="absolute -right-2 -top-1.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-paper"
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

/**
 * Iconos del header: favoritas, charola del outfit (con contador) y cuenta.
 * El cajón de la charola se dibuja en el layout, dentro del perfil (la calificación usa tus colores).
 */
export function HeaderActions() {
  const garments = useGarments();
  const tray = useOutfitTray();
  const favorites = garments.status === "ready" ? garments.garments.filter((garment) => garment.favorite && !garment.archived).length : 0;
  const inTray = tray.ids.length;

  return (
    <>
      <nav aria-label="Atajos" className="ml-auto flex shrink-0 items-center gap-3 md:gap-4">
        <Link
          href="/closet?estado=favoritas"
          aria-label={favorites ? `Favoritas (${favorites})` : "Favoritas"}
          className="relative hover:text-accent"
        >
          <Heart className="size-6" strokeWidth={1.6} />
          <CountBadge count={favorites} />
        </Link>
        <button
          type="button"
          onClick={() => tray.setOpen(true)}
          aria-label={inTray ? `Charola del outfit (${inTray} prendas)` : "Charola del outfit"}
          className="relative hover:text-accent"
        >
          <ShoppingBag className="size-6" strokeWidth={1.6} />
          <CountBadge count={inTray} />
        </button>
        <UserMenu />
      </nav>
    </>
  );
}
