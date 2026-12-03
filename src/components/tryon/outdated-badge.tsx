import { History } from "lucide-react";
import { cn } from "@/components/ui/cn";

/**
 * Marca de una foto del probador que ya no corresponde a las prendas del outfit
 * (se agregó, quitó o cambió alguna después de generarla). La foto no se borra.
 */
export function OutdatedTryOnBadge({ label = "Desactualizada", className }: { label?: string; className?: string }) {
  return (
    <span
      title="Es de antes de que cambiaras las prendas del outfit"
      className={cn(
        "pointer-events-none inline-flex items-center gap-1 bg-ink/85 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-paper",
        className,
      )}
    >
      <History className="size-3" aria-hidden /> {label}
    </span>
  );
}
