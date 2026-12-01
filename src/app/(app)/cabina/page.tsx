import { Sparkles } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = { title: "La Cabina" };

export default function CabinaPage() {
  return (
    <EmptyState icon={Sparkles} title="La Cabina se está armando">
      Aquí vas a elegir Formal, Semi formal, Semi casual, Casual, Invierno o Verano, y la cabina te va a armar el
      outfit con tu propia ropa y a probártelo.
    </EmptyState>
  );
}
