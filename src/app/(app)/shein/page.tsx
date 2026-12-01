import { ShoppingBag } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = { title: "Compras en SHEIN" };

export default function SheinPage() {
  return (
    <EmptyState icon={ShoppingBag} title="Compras sugeridas">
      Aquí la IA te va a decir qué te falta en el clóset, con talla, precio estimado en MXN y el link para buscarlo en
      SHEIN.
    </EmptyState>
  );
}
