/**
 * Navegación de la tienda. Las categorías apuntan a /closet con filtros en la URL
 * (los filtros se implementan en la fase del clóset).
 */
export type NavLink = { label: string; href: string };

export const CATEGORY_NAV: ReadonlyArray<NavLink> = [
  { label: "Todo", href: "/closet" },
  { label: "Novedades", href: "/closet?orden=recientes" },
  { label: "Tops", href: "/closet?categoria=top" },
  { label: "Camisas", href: "/closet?tipo=camisa" },
  { label: "Playeras", href: "/closet?tipo=playera" },
  { label: "Sudaderas", href: "/closet?tipo=sudadera" },
  { label: "Chamarras", href: "/closet?categoria=outerwear" },
  { label: "Pantalones", href: "/closet?tipo=pantalon" },
  { label: "Jeans", href: "/closet?tipo=jeans" },
  { label: "Shorts", href: "/closet?tipo=shorts" },
  { label: "Calzado", href: "/closet?categoria=footwear" },
  { label: "Gorras", href: "/closet?categoria=headwear" },
  { label: "Accesorios", href: "/closet?categoria=accessory" },
  { label: "Formal", href: "/closet?formalidad=formal" },
  { label: "Casual", href: "/closet?formalidad=casual" },
];

export type AppSection = "closet" | "cabina" | "outfits" | "shein" | "perfil";

export const APP_NAV: ReadonlyArray<{ section: AppSection; label: string; href: string }> = [
  { section: "closet", label: "Clóset", href: "/closet" },
  { section: "cabina", label: "Cabina", href: "/cabina" },
  { section: "outfits", label: "Outfits", href: "/outfits" },
  { section: "shein", label: "SHEIN", href: "/shein" },
  { section: "perfil", label: "Perfil", href: "/perfil" },
];

/** ¿El enlace de categoría coincide con la URL actual? (misma ruta y mismos parámetros) */
export function isCategoryActive(href: string, pathname: string, search: string): boolean {
  const url = new URL(href, "https://x.local");
  if (url.pathname !== pathname) return false;
  const current = new URLSearchParams(search);
  const wanted = url.searchParams;
  const keys = new Set([...current.keys(), ...wanted.keys()].filter((key) => key !== "q"));
  for (const key of keys) {
    if (current.get(key) !== wanted.get(key)) return false;
  }
  return true;
}
