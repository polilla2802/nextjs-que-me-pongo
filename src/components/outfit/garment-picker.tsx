"use client";

import { Check, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { GarmentPhoto } from "@/components/closet/garment-photo";
import { cn } from "@/components/ui/cn";
import { INPUT } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { FORMALITY_RANK } from "@/lib/cabina/outfit-rules";
import { matchesQuery } from "@/lib/closet/filters";
import { FORMALITY_LABELS, GARMENT_CATEGORY_LABELS, type Formality } from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import type { OutfitSlot } from "@/lib/schemas/outfit";

/** Lugar del outfit que se está llenando (coincide con la categoría de la prenda). */
export type PickerSlot = OutfitSlot | "accessory";

type Props = {
  /** null = cerrado. */
  slot: PickerSlot | null;
  garments: ReadonlyArray<Garment>;
  /** Prendas que ya lleva el outfit (se marcan). */
  selectedIds: ReadonlyArray<string>;
  /** Primero las prendas más cercanas a esta formalidad. */
  formality: Formality;
  onPick: (garment: Garment) => void;
  onClose: () => void;
};

/** Hoja para elegir una prenda del clóset para un lugar del outfit, con búsqueda. */
export function GarmentPicker({ slot, garments, selectedIds, formality, onPick, onClose }: Props) {
  const [query, setQuery] = useState("");

  const options = useMemo(() => {
    if (!slot) return [];
    const wanted = FORMALITY_RANK[formality];
    const distance = (garment: Garment) => Math.abs(FORMALITY_RANK[garment.formality] - wanted);
    return garments
      .filter((garment) => garment.category === slot && !garment.archived && matchesQuery(garment, query))
      .sort(
        (a, b) =>
          distance(a) - distance(b) || Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name, "es-MX"),
      );
  }, [slot, garments, formality, query]);

  function close() {
    setQuery("");
    onClose();
  }

  return (
    <Sheet open={slot != null} onClose={close} title={slot ? GARMENT_CATEGORY_LABELS[slot] : "Prendas"} label="Elegir prenda">
      <div className="flex flex-col gap-3">
        <label className="relative block">
          <span className="sr-only">Buscar en tu clóset</span>
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar por nombre, color, marca…"
            className={cn(INPUT, "pl-9")}
          />
        </label>
        <p className="text-xs text-muted">Primero las que van con {FORMALITY_LABELS[formality].toLowerCase()}.</p>

        {options.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center text-sm">
            <p className="font-semibold">{query.trim() ? "Ninguna prenda coincide" : "No tienes prendas para este lugar"}</p>
            <Link href="/closet/nueva" className="font-semibold underline">
              Agregar prendas
            </Link>
          </div>
        ) : (
          <ul className="grid grid-cols-3 gap-x-3 gap-y-4">
            {options.map((garment) => {
              const selected = selectedIds.includes(garment.id);
              const cover = garment.photos[0];
              return (
                <li key={garment.id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setQuery("");
                      onPick(garment);
                    }}
                    className="group flex w-full flex-col gap-1 text-left"
                  >
                    <span className={cn("relative block aspect-3/4 w-full overflow-hidden bg-surface", selected && "ring-2 ring-ink ring-offset-2")}>
                      <GarmentPhoto src={cover.thumbUrl} alt="" width={cover.width} height={cover.height} sizes="120px" />
                      {selected && (
                        <span className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-ink text-paper">
                          <Check aria-hidden className="size-3.5" />
                        </span>
                      )}
                    </span>
                    <span className="line-clamp-2 text-xs leading-snug group-hover:underline">{garment.name}</span>
                    <span className="text-[10px] uppercase tracking-wide text-muted">{FORMALITY_LABELS[garment.formality]}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Sheet>
  );
}
