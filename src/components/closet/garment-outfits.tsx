"use client";

import Link from "next/link";
import { useMemo } from "react";
import { OutfitMiniCard } from "@/components/outfit/outfit-thumbs";
import { useToday } from "@/lib/client/use-today";
import { useGarments } from "@/lib/data/garments-context";
import { useSavedOutfits } from "@/lib/data/outfits";
import { useTryOns } from "@/lib/data/tryons";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import type { Garment } from "@/lib/schemas/garment";
import { outfitContains } from "@/lib/schemas/outfit";
import { groupTryOnsByOutfit, tryOnMatchesOutfit, type TryOnRecord } from "@/lib/schemas/tryon";

const NO_GARMENTS_BY_ID: ReadonlyMap<string, Garment> = new Map();

/** "Tus outfits con esta prenda": los outfits guardados que la llevan, del más nuevo al más viejo. */
export function GarmentOutfits({ garment }: { garment: Garment }) {
  const user = useCurrentUser();
  const outfits = useSavedOutfits(user.uid);
  const tryOns = useTryOns(user.uid);
  const garments = useGarments();
  const today = useToday();
  const byId = garments.status === "ready" ? garments.byId : NO_GARMENTS_BY_ID;
  const withGarment = useMemo(
    () => (outfits.status === "ready" ? outfits.outfits.filter((outfit) => outfitContains(outfit.items, garment.id)) : []),
    [outfits, garment.id],
  );
  const tryOnsByOutfit = useMemo(
    () => (tryOns.status === "ready" ? groupTryOnsByOutfit(tryOns.tryOns) : new Map<string, TryOnRecord[]>()),
    [tryOns],
  );

  return (
    <section aria-labelledby="outfits-con-la-prenda" className="flex flex-col gap-4 border-t border-line pt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="outfits-con-la-prenda" className="font-display text-lg font-extrabold uppercase tracking-wide">
          Tus outfits con esta prenda
          {withGarment.length > 0 && <span className="ml-2 align-middle text-sm font-semibold text-muted">({withGarment.length})</span>}
        </h2>
        {withGarment.length > 0 && (
          <Link href="/outfits" className="text-sm font-semibold hover:underline">
            Ver todos tus outfits
          </Link>
        )}
      </div>

      {outfits.status === "loading" ? (
        <div aria-busy="true" aria-label="Cargando" className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="flex flex-col gap-2">
              <div className="skeleton aspect-3/4 w-full" />
              <div className="skeleton h-3 w-3/4" />
            </div>
          ))}
        </div>
      ) : outfits.status === "error" ? (
        <p role="alert" className="text-sm text-danger">
          {outfits.message}
        </p>
      ) : withGarment.length === 0 ? (
        <p className="text-sm text-muted">
          Todavía no está en ningún outfit guardado. Ponla en la charola para armar uno o pídele uno a{" "}
          <Link href="/cabina" className="font-semibold text-ink underline">
            La Cabina
          </Link>
          .
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-5">
          {withGarment.map((outfit) => (
            <li key={outfit.id}>
              <OutfitMiniCard
                outfit={outfit}
                byId={byId}
                cover={(tryOnsByOutfit.get(outfit.id) ?? []).find((record) => tryOnMatchesOutfit(record, outfit.items)) ?? null}
                today={today}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
