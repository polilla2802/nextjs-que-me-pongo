"use client";

import { useId } from "react";
import { cn } from "@/components/ui/cn";
import {
  FORMALITIES,
  FORMALITY_LABELS,
  OCCASION_LABELS,
  OCCASIONS,
  SEASON_LABELS,
  SEASONS,
  type Formality,
  type Occasion,
  type Season,
} from "@/lib/schemas/enums";

type Props = {
  formality: Formality | null;
  onFormality: (formality: Formality) => void;
  season: Season | null;
  onSeason: (season: Season | null) => void;
  occasion: Occasion | null;
  onOccasion: (occasion: Occasion | null) => void;
  notes: string;
  onNotes: (notes: string) => void;
  canGenerate: boolean;
  loading: boolean;
  onGenerate: () => void;
  hint: string | null;
};

function BrassKey({ label, pressed, onClick }: { label: string; pressed: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} className="brass-key">
      <span aria-hidden className="knob" />
      <span className="plate brass">{label}</span>
    </button>
  );
}

/** Tablero de madera con placas de latón: formalidad, temporada, ocasión y "¡Vísteme!". */
export function ControlPanel({
  formality,
  onFormality,
  season,
  onSeason,
  occasion,
  onOccasion,
  notes,
  onNotes,
  canGenerate,
  loading,
  onGenerate,
  hint,
}: Props) {
  const notesId = useId();

  return (
    <div className="wood-panel flex flex-col gap-5 p-4 sm:p-6">
      <div className="brass mx-auto px-7 py-2 text-center">
        <p className="font-brass text-2xl font-extrabold italic leading-none sm:text-3xl">La Cabina</p>
        <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.35em]">Vestidor automático</p>
      </div>

      <div role="group" aria-label="Formalidad" className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4">
        {FORMALITIES.map((value) => (
          <BrassKey key={value} label={FORMALITY_LABELS[value]} pressed={formality === value} onClick={() => onFormality(value)} />
        ))}
      </div>

      <div role="group" aria-label="Temporada (opcional)" className="mx-auto grid w-full max-w-xs grid-cols-2 gap-3">
        {SEASONS.map((value) => (
          <BrassKey
            key={value}
            label={SEASON_LABELS[value]}
            pressed={season === value}
            onClick={() => onSeason(season === value ? null : value)}
          />
        ))}
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-[11px] font-bold uppercase tracking-[0.2em] text-cream">Ocasión (opcional)</legend>
        <div className="flex flex-wrap gap-2">
          {OCCASIONS.map((value) => {
            const active = occasion === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                onClick={() => onOccasion(active ? null : value)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                  active ? "border-cream bg-cream text-wood-dark" : "border-brass/70 text-cream hover:bg-white/10",
                )}
              >
                {OCCASION_LABELS[value]}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={notesId} className="text-[11px] font-bold uppercase tracking-[0.2em] text-cream">
          Algo más (opcional)
        </label>
        <input
          id={notesId}
          value={notes}
          maxLength={300}
          onChange={(event) => onNotes(event.target.value)}
          placeholder="Hace calor, voy en bici, quiero verme más alto…"
          className="h-11 border border-brass/60 bg-wood-dark/60 px-3 text-sm text-paper placeholder:text-paper/45 focus:border-cream focus:outline-none"
        />
      </div>

      <div className="flex flex-col items-center gap-2 pt-1">
        <button
          type="button"
          onClick={onGenerate}
          disabled={!canGenerate || loading}
          className="visteme rounded-full px-10 py-4 font-display text-xl font-extrabold uppercase tracking-wider text-paper"
        >
          {loading ? "Escaneando…" : "¡Vísteme!"}
        </button>
        {hint && <p className="text-center text-xs text-cream">{hint}</p>}
      </div>
    </div>
  );
}
