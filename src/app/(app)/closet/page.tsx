import type { Metadata } from "next";
import { ClosetView } from "@/components/closet/closet-view";

export const metadata: Metadata = { title: "Mi clóset" };

/** La tienda del clóset. Los filtros viven en la URL (dentro del <Suspense> del layout). */
export default function ClosetPage() {
  return <ClosetView />;
}
