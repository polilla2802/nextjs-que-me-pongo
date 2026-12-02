"use client";

import { useEffect, useState } from "react";
import { MAX_COMBINATIONS } from "@/lib/cabina/catalog";
import { BODY_SHAPE_INFO, BUILD_LABELS, SKIN_TONE_INFO } from "@/lib/schemas/enums";
import { getBodyPhotos, type ProfileDraft } from "@/lib/schemas/profile";
import { BodySilhouette } from "./body-silhouette";

export type CrtPhase = "idle" | "loading" | "done" | "error";

type Props = {
  profile: ProfileDraft;
  phase: CrtPhase;
  status: string;
  combinations: number;
};

/** Contador rojo de combinaciones; gira mientras la cabina trabaja. */
function CombinationCounter({ value, rolling }: { value: number; rolling: boolean }) {
  const [spinning, setSpinning] = useState(value);

  useEffect(() => {
    if (!rolling || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => setSpinning(Math.floor(Math.random() * MAX_COMBINATIONS)), 90);
    return () => window.clearInterval(timer);
  }, [rolling]);

  const shown = rolling ? spinning : value;
  return (
    <p className="crt-counter flex flex-wrap items-baseline justify-between gap-x-2 border-t border-crt/25 pt-2 font-mono">
      <span className="text-lg font-bold sm:text-xl">{shown.toLocaleString("es-MX")}</span>
      <span className="text-[10px] uppercase tracking-widest">combinaciones</span>
    </p>
  );
}

function Readout({ label, value }: { label: string; value: string | undefined }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-crt/15 pb-1">
      <dt className="shrink-0 opacity-70">{label}</dt>
      <dd className="min-w-0 break-words text-right font-bold">{value || "—"}</dd>
    </div>
  );
}

/** Pantalla verde de la cabina: silueta escaneada, lecturas del perfil y estado. */
export function CrtScreen({ profile, phase, status, combinations }: Props) {
  const photoCount = Object.values(getBodyPhotos(profile)).filter(Boolean).length;
  return (
    <div className="crt p-2.5 sm:p-3">
      <div className="crt-glass flex flex-col gap-3 p-4 font-mono text-[11px] sm:text-xs">
        <div className="flex items-center justify-between uppercase tracking-[0.2em] opacity-80">
          <span>Escáner corporal</span>
          <span>{phase === "loading" ? "● Analizando" : "● En línea"}</span>
        </div>

        {/* En celulares angostos la silueta va arriba y las lecturas debajo, para que no se partan las palabras. */}
        <div className="grid grid-cols-1 items-center gap-3 min-[400px]:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
          <div className="relative h-48 overflow-hidden min-[400px]:h-56 sm:h-64">
            <BodySilhouette profile={profile} />
            {phase === "loading" && <div aria-hidden className="crt-sweep" />}
          </div>
          <dl className="flex flex-col gap-1.5 uppercase">
            <Readout label="Estatura" value={profile.heightCm ? `${(profile.heightCm / 100).toFixed(2)} m` : undefined} />
            <Readout label="Peso" value={profile.weightKg ? `${profile.weightKg} kg` : undefined} />
            <Readout label="Complexión" value={profile.build ? BUILD_LABELS[profile.build] : undefined} />
            <Readout label="Cuerpo" value={profile.bodyShape ? BODY_SHAPE_INFO[profile.bodyShape].label : undefined} />
            <Readout label="Talla" value={profile.sizes?.top} />
            <Readout label="Piel" value={profile.skinTone ? SKIN_TONE_INFO[profile.skinTone].label : undefined} />
            <Readout label="Fotos" value={photoCount ? `${photoCount} de 4` : "Faltan"} />
          </dl>
        </div>

        <p role="status" aria-live="polite" className="min-h-[2.6em] uppercase leading-snug">
          &gt; {status}
          <span aria-hidden className="crt-cursor">
            _
          </span>
        </p>

        <CombinationCounter value={combinations} rolling={phase === "loading"} />
      </div>
    </div>
  );
}
