import { Layers } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = { title: "Outfits" };

export default function OutfitsPage() {
  return (
    <EmptyState icon={Layers} title="Aún no tienes outfits">
      Los outfits que guardes desde La Cabina aparecerán aquí, junto con los días que los usaste.
    </EmptyState>
  );
}
