import { Shirt } from "lucide-react";
import type { Metadata } from "next";
import { PromoBanner } from "@/components/store/promo-banner";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = { title: "Mi clóset" };

export default function ClosetPage() {
  return (
    <div className="flex flex-col gap-6">
      <PromoBanner />
      <nav aria-label="Ruta" className="text-sm text-muted">
        <span className="text-ink">Mi clóset</span>
      </nav>
      <EmptyState icon={Shirt} title="Tu clóset está vacío">
        Muy pronto vas a poder subir tus prendas desde aquí: les tomas foto, la IA las etiqueta y las ves como en una
        tienda, filtradas por color, tipo y ocasión.
      </EmptyState>
    </div>
  );
}
