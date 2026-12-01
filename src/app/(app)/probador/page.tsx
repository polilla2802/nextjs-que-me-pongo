import { Camera } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = { title: "Probador" };

export default function ProbadorPage() {
  return (
    <EmptyState
      icon={Camera}
      title="El probador llega pronto"
      action={
        <Link href="/perfil#foto" className={buttonClasses({ variant: "secondary", className: "mt-2" })}>
          Subir mi foto de cuerpo completo
        </Link>
      }
    >
      Aquí verás cómo te quedan tus outfits con IA y cuánto llevas gastado en el mes. Mientras, sube tu foto de cuerpo
      completo en tu perfil.
    </EmptyState>
  );
}
