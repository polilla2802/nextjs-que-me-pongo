import { useId } from "react";
import { cn } from "@/components/ui/cn";
import { COLOR_FAMILY_INFO, type ColorFamily, type GarmentCategory } from "@/lib/schemas/enums";

/** Siluetas sencillas por categoría (viewBox 0 0 100 100). Las líneas son detalles: cuello, cierre, agujeta. */
const SHAPES: Readonly<Record<GarmentCategory, { body: string; lines?: string }>> = {
  top: {
    body: "M36 16 L44 13 Q50 20 56 13 L64 16 L84 30 L76 44 L68 38 L68 86 L32 86 L32 38 L24 44 L16 30 Z",
  },
  bottom: {
    body: "M31 12 H69 L74 88 H56 L50 38 L44 88 H26 Z",
    lines: "M31 20 H69",
  },
  onepiece: {
    body: "M40 12 H60 L60 30 Q66 38 76 88 H24 Q34 38 40 30 Z",
    lines: "M40 30 Q50 34 60 30",
  },
  outerwear: {
    body: "M36 14 L44 11 L50 24 L56 11 L64 14 L82 26 L88 76 L78 78 L70 42 L70 88 L30 88 L30 42 L22 78 L12 76 L18 26 Z",
    lines: "M50 24 V88",
  },
  footwear: {
    body: "M12 74 L14 46 Q24 46 34 56 L56 62 Q80 64 88 72 L88 80 L12 80 Z",
    lines: "M32 54 L38 50 M38 58 L44 54",
  },
  headwear: {
    body: "M22 62 Q22 28 50 26 Q76 28 78 62 Z M50 62 H90 Q90 70 78 70 H50 Z",
    lines: "M50 26 V62",
  },
  accessory: {
    body: "M22 42 H78 L82 86 H18 Z",
    lines: "M38 42 Q38 22 50 22 Q62 22 62 42",
  },
};

/**
 * Ilustración de la categoría pintada del color sugerido: es lo que muestra una sugerencia de SHEIN
 * mientras la persona no sube la foto del producto.
 */
export function CategoryIllustration({
  category,
  colorFamily,
  className,
}: {
  category: GarmentCategory;
  colorFamily: ColorFamily;
  className?: string;
}) {
  // El id va en url(#…): solo letras, números, guion y guion bajo.
  const gradientId = `degradado-${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
  const color = COLOR_FAMILY_INFO[colorFamily].hex;
  const multicolor = colorFamily === "multicolor";
  const shape = SHAPES[category];
  return (
    <div
      aria-hidden
      className={cn("absolute inset-0 flex items-center justify-center", className)}
      // Fondo con un toque del color, como la foto de estudio de una tienda.
      style={{ background: multicolor ? "#f6f1ea" : `color-mix(in oklab, ${color} 12%, #f6f6f6)` }}
    >
      <svg viewBox="0 0 100 100" className="h-3/5 w-3/5 drop-shadow-sm">
        {multicolor && (
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#d62828" />
              <stop offset="35%" stopColor="#f6d04d" />
              <stop offset="70%" stopColor="#3b6fd8" />
              <stop offset="100%" stopColor="#8e5bd0" />
            </linearGradient>
          </defs>
        )}
        <path
          d={shape.body}
          fill={multicolor ? `url(#${gradientId})` : color}
          fillRule="evenodd"
          stroke="rgb(0 0 0 / 0.35)"
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
        {shape.lines && (
          <path d={shape.lines} fill="none" stroke="rgb(0 0 0 / 0.3)" strokeWidth={1.5} strokeLinecap="round" />
        )}
      </svg>
    </div>
  );
}
