"use client";

import { ChevronDown } from "lucide-react";
import { swatchBackground } from "@/components/ui/color-swatches";
import { cn } from "@/components/ui/cn";
import { FACET_LABELS, facetOptions, type ClosetFilters, type FacetCounts, type FacetKey, type FacetOption } from "@/lib/closet/filters";
import type { ColorFamily } from "@/lib/schemas/enums";

const SECTIONS: ReadonlyArray<{ key: FacetKey; open: boolean }> = [
  { key: "categoria", open: true },
  { key: "tipo", open: true },
  { key: "color", open: true },
  { key: "formalidad", open: true },
  { key: "temporada", open: true },
  { key: "talla", open: true },
  { key: "estilo", open: false },
  { key: "ocasion", open: false },
  { key: "estado", open: true },
];

type Props = {
  filters: ClosetFilters;
  counts: FacetCounts;
  onToggle: (key: FacetKey, value: string) => void;
};

/** Barra de filtros de la tienda: secciones plegables con conteos. */
export function FilterPanel({ filters, counts, onToggle }: Props) {
  return (
    <div className="flex flex-col divide-y divide-line">
      {SECTIONS.map(({ key, open }) => {
        const options = facetOptions(key, counts, filters);
        if (!options.length) return null;
        const selected = filters[key].length;
        return (
          <details key={key} open={open || selected > 0} className="group py-3.5 first:pt-0">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold uppercase tracking-wide [&::-webkit-details-marker]:hidden">
              <span>
                {FACET_LABELS[key]}
                {selected > 0 && <span className="ml-1 text-accent">({selected})</span>}
              </span>
              <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
            </summary>
            <div className={cn("mt-3 grid gap-x-3 gap-y-2.5", key === "color" || key === "talla" ? "grid-cols-2" : "grid-cols-1")}>
              {options.map((option) =>
                key === "color" ? (
                  <ColorOption key={option.value} option={option} onToggle={() => onToggle(key, option.value)} />
                ) : (
                  <CheckOption key={option.value} option={option} onToggle={() => onToggle(key, option.value)} />
                ),
              )}
            </div>
          </details>
        );
      })}
    </div>
  );
}

function CheckOption({ option, onToggle }: { option: FacetOption; onToggle: () => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 text-sm">
      <input type="checkbox" checked={option.checked} onChange={onToggle} className="size-4 shrink-0 accent-ink" />
      <span className={cn("min-w-0 flex-1 truncate", option.checked && "font-semibold")}>{option.label}</span>
      <span className="text-xs tabular-nums text-muted">{option.count}</span>
    </label>
  );
}

function ColorOption({ option, onToggle }: { option: FacetOption; onToggle: () => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" checked={option.checked} onChange={onToggle} className="peer sr-only" />
      <span
        aria-hidden
        className="size-6 shrink-0 rounded-full border border-black/15 ring-ink ring-offset-2 peer-checked:ring-2 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ink"
        style={{ background: swatchBackground(option.value as ColorFamily) }}
      />
      <span className={cn("min-w-0 flex-1 truncate", option.checked && "font-semibold")}>{option.label}</span>
      <span className="text-xs tabular-nums text-muted">{option.count}</span>
    </label>
  );
}
