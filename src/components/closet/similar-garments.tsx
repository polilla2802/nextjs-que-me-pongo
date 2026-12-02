"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useEmbeddings } from "@/lib/data/embeddings-context";
import { useGarments } from "@/lib/data/garments-context";
import { rankBySimilarity } from "@/lib/embeddings";
import type { Garment } from "@/lib/schemas/garment";
import { GarmentPhoto } from "./garment-photo";

const NO_GARMENTS: Garment[] = [];
const SHOWN = 4;
/** Con FashionSigLIP, dos fotos sin relación quedan alrededor de 0.5; la misma prenda volteada, en 0.98. */
const NEARLY_IDENTICAL = 0.93;
const VERY_SIMILAR = 0.85;

/** Las prendas de tu clóset que más se parecen a esta por su foto (huellas de estilo, sin costo). */
export function SimilarGarments({ garment }: { garment: Garment }) {
  const embeddings = useEmbeddings();
  const garmentsState = useGarments();
  const garments = garmentsState.status === "ready" ? garmentsState.garments : NO_GARMENTS;
  const vector = embeddings.vectors.get(garment.id);
  const similar = useMemo(
    () =>
      vector
        ? rankBySimilarity(
            vector,
            garments.filter((other) => other.id !== garment.id && !other.archived),
            (other) => embeddings.vectors.get(other.id),
          ).slice(0, SHOWN)
        : [],
    [vector, garments, garment.id, embeddings.vectors],
  );

  if (embeddings.status === "unavailable" || garment.archived) return null;
  if (!vector) {
    return embeddings.status === "syncing" ? (
      <p className="text-xs text-muted">Calculando su huella de estilo para encontrar prendas parecidas…</p>
    ) : null;
  }
  if (!similar.length) return null;
  const twin = similar[0].score >= NEARLY_IDENTICAL ? similar[0].item : null;

  return (
    <section aria-labelledby="parecidas" className="flex flex-col gap-2">
      <h2 id="parecidas" className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">
        Parecidas en tu clóset
      </h2>
      {twin && (
        <p className="text-sm">
          ¿La tienes repetida? <strong>{twin.name}</strong> es casi idéntica por su foto.
        </p>
      )}
      <ul className="grid grid-cols-4 gap-2">
        {similar.map(({ item, score }) => {
          const photo = item.photos[0];
          return (
            <li key={item.id}>
              <Link href={`/closet/${item.id}`} className="group flex flex-col gap-1">
                <span className="relative block aspect-3/4 overflow-hidden bg-surface">
                  <GarmentPhoto src={photo.thumbUrl} alt="" width={photo.width} height={photo.height} sizes="(min-width: 768px) 10vw, 22vw" />
                </span>
                <span className="line-clamp-2 text-[11px] leading-snug group-hover:underline">{item.name}</span>
                {score >= VERY_SIMILAR && (
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-accent">
                    {score >= NEARLY_IDENTICAL ? "Casi idéntica" : "Muy parecida"}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      <p className="text-[11px] text-muted">Por su foto principal, con FashionSigLIP (sin costo).</p>
    </section>
  );
}
