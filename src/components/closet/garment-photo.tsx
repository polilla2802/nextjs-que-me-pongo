import Image from "next/image";
import { cn } from "@/components/ui/cn";

type Props = {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  sizes: string;
  /** Mostrar la prenda completa aunque sea vertical (p. ej. en el detalle). */
  contain?: boolean;
  /** Cargar de inmediato (la imagen principal de la pantalla). */
  eager?: boolean;
  className?: string;
};

/**
 * Foto de prenda para un contenedor 3:4 con `position: relative`.
 * Las verticales llenan la tarjeta; las horizontales se ven completas.
 * Sin optimización de Next: las URLs de Storage llevan token y ya subimos miniaturas.
 */
export function GarmentPhoto({ src, alt, width, height, sizes, contain, eager, className }: Props) {
  const portrait = !width || !height || height / width >= 1.15;
  return (
    <Image
      src={src}
      alt={alt}
      fill
      unoptimized
      sizes={sizes}
      loading={eager ? "eager" : "lazy"}
      className={cn(contain || !portrait ? "object-contain p-2" : "object-cover", className)}
    />
  );
}
