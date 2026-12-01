import { Camera } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = { title: "Probador" };

export default function ProbadorPage() {
  return (
    <EmptyState icon={Camera} title="Probador">
      Sube una foto tuya de cuerpo completo y aquí verás tus try-ons y cuánto llevas gastado en el mes.
    </EmptyState>
  );
}
