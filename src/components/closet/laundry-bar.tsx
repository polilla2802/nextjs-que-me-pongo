"use client";

import { Sparkles, WashingMachine } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { inLaundry, laundryGarments } from "@/lib/closet/laundry";
import { describeSaveError } from "@/lib/data/garments";
import { pluralize } from "@/lib/format";
import type { Garment } from "@/lib/schemas/garment";

type Props = {
  garments: ReadonlyArray<Garment>;
  /** Ya se están viendo solo las de la lavandería (filtro de Estado). */
  showing: boolean;
  onShow: () => void;
  /** Marca como limpias esas prendas. */
  onWash: (ids: string[]) => Promise<void>;
};

/** Lo que está en la lavandería, con «Ver» y «Lavé todo» (que pregunta antes, por si fue un toque sin querer). */
export function LaundryBar({ garments, showing, onShow, onWash }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const count = laundryGarments(garments).length;
  if (count === 0) return null;
  const one = count === 1;

  async function washAll() {
    setBusy(true);
    setError(null);
    try {
      // También las archivadas que se quedaron en la lavandería, para no dejarlas marcadas.
      await onWash(garments.filter(inLaundry).map((garment) => garment.id));
      setConfirming(false);
    } catch (failure) {
      setError(describeSaveError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="region" aria-label="Lavandería" className="flex flex-col gap-2 border border-laundry/30 bg-laundry-soft px-3 py-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <WashingMachine aria-hidden className="size-5 shrink-0 text-laundry" />
        <p className="min-w-0 flex-1">
          <strong className="font-semibold">{pluralize(count, "prenda", "prendas")} en la lavandería.</strong>{" "}
          <span className="text-muted">
            La cabina no {one ? "la usa hasta que esté limpia" : "las usa hasta que estén limpias"}.
          </span>
        </p>
        {!confirming && (
          <div className="flex gap-2">
            {!showing && (
              <Button size="sm" variant="secondary" onClick={onShow}>
                Ver
              </Button>
            )}
            <Button size="sm" onClick={() => setConfirming(true)}>
              <Sparkles className="size-3.5" /> Lavé todo
            </Button>
          </div>
        )}
      </div>
      {confirming && (
        <div className="flex flex-wrap items-center gap-2 sm:pl-8">
          <span>{one ? "¿Ya está limpia?" : `¿Ya están limpias las ${count}?`}</span>
          <Button size="sm" disabled={busy} onClick={() => void washAll()}>
            {one ? "Sí, ya está limpia" : "Sí, ya están limpias"}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
            Cancelar
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-danger sm:pl-8">
          {error}
        </p>
      )}
    </div>
  );
}
