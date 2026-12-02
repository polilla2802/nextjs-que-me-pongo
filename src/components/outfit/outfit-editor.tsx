"use client";

import { Plus, RefreshCw, X } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { GarmentPhoto } from "@/components/closet/garment-photo";
import { FORMALITY_LABELS, type Formality } from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import {
  MAX_ACCESSORIES,
  OUTFIT_SLOT_LABELS,
  OUTFIT_SLOTS,
  outfitGarmentIds,
  placeInOutfit,
  removeFromOutfit,
  type OutfitItems,
  type OutfitSlot,
} from "@/lib/schemas/outfit";
import { GarmentPicker, type PickerSlot } from "./garment-picker";

type Props = {
  items: OutfitItems;
  onChange: (items: OutfitItems) => void;
  garments: ReadonlyArray<Garment>;
  byId: ReadonlyMap<string, Garment>;
  /** Para ordenar el selector: primero las prendas de esta formalidad. */
  formality: Formality;
};

/** Qué pasa al llenar un lugar que choca con otro (una pieza contra arriba + abajo). */
function replaceHint(slot: OutfitSlot, items: OutfitItems): string | null {
  if (slot === "onepiece" && (items.top || items.bottom)) return "Reemplaza arriba y abajo";
  if ((slot === "top" || slot === "bottom") && items.onepiece) return "Reemplaza la pieza";
  return null;
}

/** Lugares del outfit para quitar, cambiar o agregar prendas del clóset. */
export function OutfitSlotsEditor({ items, onChange, garments, byId, formality }: Props) {
  const [picking, setPicking] = useState<PickerSlot | null>(null);

  // Si la página se oculta (navegación con <Activity>), el selector no debe seguir abierto al volver.
  useLayoutEffect(() => () => setPicking(null), []);

  return (
    <>
      <ul className="flex flex-col divide-y divide-line border-y border-line">
        {OUTFIT_SLOTS.map((slot) => {
          const id = items[slot];
          return id ? (
            <PieceRow
              key={slot}
              label={OUTFIT_SLOT_LABELS[slot]}
              garment={byId.get(id) ?? null}
              onChange={() => setPicking(slot)}
              onRemove={() => onChange(removeFromOutfit(items, id))}
            />
          ) : (
            <AddRow key={slot} label={OUTFIT_SLOT_LABELS[slot]} hint={replaceHint(slot, items)} onAdd={() => setPicking(slot)} />
          );
        })}
        {items.accessories.map((id) => (
          <PieceRow
            key={id}
            label={OUTFIT_SLOT_LABELS.accessory}
            garment={byId.get(id) ?? null}
            onRemove={() => onChange(removeFromOutfit(items, id))}
          />
        ))}
        {items.accessories.length < MAX_ACCESSORIES && (
          <AddRow label={OUTFIT_SLOT_LABELS.accessory} hint={`Hasta ${MAX_ACCESSORIES}`} onAdd={() => setPicking("accessory")} />
        )}
      </ul>

      <GarmentPicker
        slot={picking}
        garments={garments}
        selectedIds={outfitGarmentIds(items)}
        formality={formality}
        onPick={(garment) => {
          onChange(placeInOutfit(items, garment));
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />
    </>
  );
}

function PieceRow({
  label,
  garment,
  onChange,
  onRemove,
}: {
  label: string;
  /** null = la prenda ya no existe. */
  garment: Garment | null;
  /** Sin esto no se ofrece "Cambiar" (los accesorios solo se quitan o se agregan). */
  onChange?: () => void;
  onRemove: () => void;
}) {
  const cover = garment?.photos[0];
  return (
    <li className="flex items-center gap-3 py-2.5">
      <div className="relative h-16 w-12 shrink-0 overflow-hidden bg-surface">
        {cover && <GarmentPhoto src={cover.thumbUrl} alt="" width={cover.width} height={cover.height} sizes="48px" />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</p>
        <p className="line-clamp-2 text-sm">{garment ? garment.name : "Prenda eliminada"}</p>
        {garment && <p className="text-[11px] text-muted">{FORMALITY_LABELS[garment.formality]}</p>}
      </div>
      {onChange && garment && (
        <button
          type="button"
          onClick={onChange}
          aria-label={`Cambiar ${garment.name}`}
          className="flex items-center gap-1 p-2 text-xs font-semibold hover:underline"
        >
          <RefreshCw aria-hidden className="size-3.5" />
          {/* En celulares muy angostos solo el ícono, para que se lea el nombre de la prenda. */}
          <span className="max-[359px]:sr-only">Cambiar</span>
        </button>
      )}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Quitar ${garment?.name ?? "la prenda eliminada"}`}
        className="p-2 hover:bg-surface"
      >
        <X aria-hidden className="size-4" />
      </button>
    </li>
  );
}

function AddRow({ label, hint, onAdd }: { label: string; hint: string | null; onAdd: () => void }) {
  return (
    <li>
      <button type="button" onClick={onAdd} className="flex w-full items-center gap-3 py-2.5 text-left text-sm hover:bg-surface">
        <span className="flex h-10 w-12 shrink-0 items-center justify-center border border-dashed border-line text-muted">
          <Plus aria-hidden className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</span>
          <span className="block text-sm">
            Agregar{hint && <span className="text-xs text-muted"> · {hint}</span>}
          </span>
        </span>
      </button>
    </li>
  );
}
