"use client";

import { COLOR_FAMILIES, COLOR_FAMILY_INFO, type ColorFamily } from "@/lib/schemas/enums";
import { cn } from "./cn";

const MULTICOLOR = "conic-gradient(#f28c38, #f6d04d, #3e8e55, #3b6fd8, #8e5bd0, #d62828, #f28c38)";

export function swatchBackground(color: ColorFamily): string {
  return color === "multicolor" ? MULTICOLOR : COLOR_FAMILY_INFO[color].hex;
}

type Props = {
  legend: string;
  value: ColorFamily[] | undefined;
  onChange: (value: ColorFamily[]) => void;
  hint?: string;
  /** Colores que no se pueden elegir (p. ej. los que ya están en la otra lista). */
  disabled?: ReadonlyArray<ColorFamily>;
};

/** Muestras circulares con nombre en dos columnas, como el filtro de color de la tienda. */
export function ColorSwatches({ legend, value = [], onChange, hint, disabled = [] }: Props) {
  const selected = new Set(value);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold">{legend}</legend>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        {COLOR_FAMILIES.map((color) => {
          const active = selected.has(color);
          const isDisabled = disabled.includes(color);
          return (
            <button
              key={color}
              type="button"
              role="checkbox"
              aria-checked={active}
              disabled={isDisabled}
              onClick={() =>
                onChange(active ? value.filter((item) => item !== color) : COLOR_FAMILIES.filter((key) => key === color || selected.has(key)))
              }
              className="flex items-center gap-2.5 text-left text-sm disabled:opacity-30"
            >
              <span
                aria-hidden
                className={cn(
                  "size-7 shrink-0 rounded-full border border-black/15 ring-offset-2 transition",
                  active && "ring-2 ring-ink",
                )}
                style={{ background: swatchBackground(color) }}
              />
              <span className={cn(active && "font-semibold")}>{COLOR_FAMILY_INFO[color].label}</span>
            </button>
          );
        })}
      </div>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </fieldset>
  );
}
