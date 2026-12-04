"use client";

import { ErrorFallback } from "@/components/ui/error-fallback";

/** Si falla una sección de la app, el header y la barra de abajo se quedan para poder ir a otra. */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorFallback error={error} retry={retry} home={{ href: "/closet", label: "Ir a mi clóset" }} />;
}
