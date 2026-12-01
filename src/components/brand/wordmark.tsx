import { cn } from "@/components/ui/cn";

/** Logotipo de texto: mayúsculas gruesas y espaciadas. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("font-display font-extrabold uppercase tracking-[0.18em] leading-none", className)}>
      Qué me pongo
    </span>
  );
}
