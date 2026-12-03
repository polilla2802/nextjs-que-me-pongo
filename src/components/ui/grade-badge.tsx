import { formatGrade, gradeColor, type GradeColor } from "@/lib/cabina/analysis";
import { cn } from "./cn";

/** El color de la calificación sobre fondo oscuro (insignias negras, pestaña activa). */
const ON_DARK: Readonly<Record<GradeColor, string>> = {
  red: "text-grade-red",
  orange: "text-grade-orange",
  yellow: "text-grade-yellow",
  green: "text-grade-green",
};

/** El mismo color, más oscuro, para fondo blanco. */
const ON_LIGHT: Readonly<Record<GradeColor, string>> = {
  red: "text-grade-red-ink",
  orange: "text-grade-orange-ink",
  yellow: "text-grade-yellow-ink",
  green: "text-grade-green-ink",
};

/** Clase de color de una calificación (rojo, naranja, amarillo o verde) según el fondo donde va. */
export function gradeTextClass(grade: number, { ok = true, surface = "dark" }: { ok?: boolean; surface?: "dark" | "light" } = {}): string {
  const color = gradeColor(grade, ok);
  return surface === "dark" ? ON_DARK[color] : ON_LIGHT[color];
}

type Props = {
  grade: number;
  /** false si el outfit rompe una regla dura: va en rojo. */
  ok?: boolean;
  size?: "sm" | "lg";
  title?: string;
  className?: string;
};

/** Calificación de 0 a 10 en una insignia negra, pintada del color que le toca. */
export function GradeBadge({ grade, ok = true, size = "sm", title, className }: Props) {
  return (
    <span
      title={title}
      className={cn(
        "shrink-0 bg-ink font-mono tabular-nums",
        size === "sm" ? "px-1.5 py-0.5 text-xs" : "px-2 py-0.5 text-2xl font-bold leading-tight",
        gradeTextClass(grade, { ok }),
        className,
      )}
    >
      {formatGrade(grade)}
    </span>
  );
}
