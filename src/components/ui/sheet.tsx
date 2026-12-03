"use client";

import { X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { cn } from "./cn";

type SheetProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** Etiqueta accesible si el título no es texto simple. */
  label?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** En escritorio: cajón a la derecha (por defecto) o ventana al centro. */
  placement?: "side" | "center";
};

/**
 * Panel modal con <dialog>: hoja inferior en celular y, en escritorio, cajón lateral o ventana al centro.
 * El <dialog> nativo atrapa el foco y se cierra con Esc.
 */
export function Sheet({ open, onClose, title, label, children, footer, placement = "side" }: SheetProps) {
  const center = placement === "center";
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!open) {
      if (dialog.open) dialog.close();
      return;
    }
    if (!dialog.open) dialog.showModal();
    // Sin scroll de la página de fondo mientras la hoja está abierta.
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = previous;
    };
  }, [open]);

  // Si la página se oculta (navegación con <Activity>) con la hoja abierta, se cierra.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-label={label ?? (typeof title === "string" ? title : undefined)}
      onClose={onClose}
      onClick={(event) => {
        // Clic en el fondo oscuro (fuera del panel).
        if (event.target === event.currentTarget) onClose();
      }}
      className={cn(
        "fixed inset-x-0 bottom-0 top-auto m-0 h-auto max-h-[88dvh] w-full max-w-none border-0 bg-paper p-0 text-ink shadow-2xl backdrop:bg-black/45",
        center ? "md:inset-0 md:m-auto md:h-fit md:max-h-[85dvh] md:w-[28rem]" : "md:inset-y-0 md:left-auto md:right-0 md:h-dvh md:max-h-none md:w-[26rem]",
        "transition-[translate,opacity] duration-200 ease-out starting:open:translate-y-6 starting:open:opacity-0 motion-reduce:transition-none",
        center ? "md:starting:open:translate-y-3" : "md:starting:open:translate-x-6 md:starting:open:translate-y-0",
      )}
    >
      <div className={cn("flex max-h-[88dvh] flex-col", center ? "md:max-h-[85dvh]" : "md:h-full md:max-h-none")}>
        <header className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
          <h2 className="font-display text-base font-extrabold uppercase tracking-wide">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="-mr-2 p-2 hover:bg-surface">
            <X className="size-5" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        {footer && (
          <footer className="border-t border-line px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">{footer}</footer>
        )}
      </div>
    </dialog>
  );
}
