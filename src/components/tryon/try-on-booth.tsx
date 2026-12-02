"use client";

import { Check, Clock, RotateCcw, Sparkles, TriangleAlert, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { describeAiError, requestTryOnStep } from "@/lib/client/ai-fetch";
import { describeSaveError } from "@/lib/data/garments";
import { useGarments } from "@/lib/data/garments-context";
import { useProfile } from "@/lib/data/profile-context";
import { saveTryOn } from "@/lib/data/tryons";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import { formatApproxMXN, pluralize } from "@/lib/format";
import { FORMALITIES, FORMALITY_LABELS, type Formality } from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import { OUTFIT_SLOT_LABELS, type OutfitSlot } from "@/lib/schemas/outfit";
import { bodyPhotoFor, getBodyPhotos } from "@/lib/schemas/profile";
import {
  BASE_SLOTS,
  creditsToUSD,
  estimateTryOnCredits,
  optionalTryOnSlots,
  TRY_ON_MODE_INFO,
  TRY_ON_MODES,
  tryOnSequence,
  type TryOnMode,
} from "@/lib/schemas/tryon";
import { useTryOn, type TryOnRequest } from "@/lib/store/try-on";

/** Cabina de prueba (modal): elige foto, prendas y calidad; FASHN viste a la persona prenda por prenda. */
export function TryOnBooth() {
  const { request, session, close } = useTryOn();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (request && !dialog.open) dialog.showModal();
    if (!request && dialog.open) dialog.close();
  }, [request]);

  return (
    <dialog
      ref={dialogRef}
      aria-label="Cabina de prueba"
      onClose={close}
      onCancel={(event) => {
        // Mientras FASHN trabaja no se cierra con Esc: las prendas ya enviadas se cobran.
        if (locked) event.preventDefault();
      }}
      className="m-auto max-h-[94dvh] w-[min(56rem,calc(100%-1.5rem))] max-w-none overflow-y-auto border-0 bg-paper p-0 text-ink shadow-2xl backdrop:bg-black/60"
    >
      {request && <BoothSession key={session} request={request} onClose={close} onLock={setLocked} />}
    </dialog>
  );
}

type Phase = "setup" | "running" | "done" | "error";

const NO_GARMENTS: ReadonlyMap<string, Garment> = new Map();

function BoothSession({ request, onClose, onLock }: { request: TryOnRequest; onClose: () => void; onLock: (locked: boolean) => void }) {
  const user = useCurrentUser();
  const profileState = useProfile();
  const garmentsState = useGarments();
  const profile = profileState.status === "ready" ? profileState.profile : {};
  const photos = getBodyPhotos(profile);
  const available = FORMALITIES.filter((formality) => photos[formality]);
  const byId = garmentsState.status === "ready" ? garmentsState.byId : NO_GARMENTS;

  const suggested = bodyPhotoFor(photos, request.formality ?? "casual");
  const [photoFormality, setPhotoFormality] = useState<Formality | null>(suggested?.formality ?? null);
  const [mode, setMode] = useState<TryOnMode>("balanced");
  const [optional, setOptional] = useState<Set<OutfitSlot>>(() => new Set(optionalTryOnSlots(request.items).filter((slot) => slot === "outerwear")));
  const [phase, setPhase] = useState<Phase>("setup");
  const [step, setStep] = useState(0);
  const [image, setImage] = useState<string | null>(null);
  const [credits, setCredits] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<{ kind: "saving" | "saved" | "error"; text?: string; id?: string } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const lastModel = useRef<string | null>(null);

  const photo = photoFormality ? photos[photoFormality] : undefined;
  const sequence = useMemo(
    () => tryOnSequence(request.items, optional).filter((piece) => byId.has(piece.id)),
    [request.items, optional, byId],
  );
  const estimated = estimateTryOnCredits(mode, sequence.length);
  const running = phase === "running";

  // Cronómetro mientras FASHN trabaja.
  useEffect(() => {
    if (!running) return;
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => {
    onLock(running);
    return () => onLock(false);
  }, [running, onLock]);

  async function save(finalImage: string, usedCredits: number, model: string, garmentIds: string[]) {
    setSaveState({ kind: "saving" });
    try {
      const id = await saveTryOn(user.uid, {
        outfitId: request.outfitId,
        image: finalImage,
        title: request.title,
        items: request.items,
        garmentIds,
        formality: request.formality,
        bodyFormality: photoFormality,
        source: request.source,
        model,
        mode,
        creditsUsed: usedCredits,
      });
      setSaveState({ kind: "saved", id });
    } catch (failure) {
      setSaveState({ kind: "error", text: describeSaveError(failure) });
    }
  }

  /** Pone las prendas una por una desde `from`; cada paso usa el resultado anterior como foto. */
  async function run(from: number) {
    if (!photo || !sequence.length) return;
    setPhase("running");
    setError(null);
    setElapsed(0);
    let current = from === 0 ? null : image;
    let total = from === 0 ? 0 : credits;
    if (from === 0) {
      setImage(null);
      setCredits(0);
    }
    for (let index = from; index < sequence.length; index += 1) {
      const garment = byId.get(sequence[index].id);
      if (!garment) continue;
      setStep(index);
      const main = garment.photos[0];
      try {
        const result = await requestTryOnStep({
          model: current ? { kind: "previous", image: current } : { kind: "photo", url: photo.url },
          garment: { url: main.url, category: garment.category, type: garment.type, view: main.view, printPlacement: garment.printPlacement },
          mode,
        });
        current = result.image;
        total += result.creditsUsed;
        lastModel.current = result.model;
        setImage(result.image);
        setCredits(total);
      } catch (failure) {
        setError(describeAiError(failure));
        setPhase("error");
        return;
      }
    }
    setPhase("done");
    if (current) void save(current, total, lastModel.current ?? "tryon-max", sequence.map((piece) => piece.id));
  }

  const windowImage = image ?? photo?.url ?? null;
  const currentGarment = sequence[step] ? byId.get(sequence[step].id) : undefined;

  return (
    <div className="flex flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Cabina de prueba</p>
          <h2 className="truncate font-display text-lg font-extrabold uppercase tracking-wide">{request.title}</h2>
        </div>
        {!running && (
          <button type="button" onClick={onClose} aria-label="Cerrar" className="-mr-2 p-2 hover:bg-surface">
            <X className="size-5" />
          </button>
        )}
      </header>

      <div className="grid gap-6 p-5 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] md:gap-8">
        <Booth image={windowImage} imageKey={image ? `paso-${step}-${credits}` : "foto"} running={running} />

        <div className="flex min-w-0 flex-col gap-5">
          {phase === "setup" && (
            <>
              {available.length === 0 ? (
                <div className="flex flex-col gap-3 border border-accent/40 bg-accent-soft p-4 text-sm">
                  <p>
                    <strong>Falta tu foto de cuerpo completo.</strong> Súbela en tu perfil (una por ocasión) y vuelve a la cabina.
                  </p>
                  <Link href="/perfil#foto" onClick={onClose} className={buttonClasses({ size: "sm", className: "self-start" })}>
                    Subir mis fotos
                  </Link>
                </div>
              ) : (
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-2 text-sm font-semibold">Foto de cuerpo completo</legend>
                  <div className="flex flex-wrap gap-2">
                    {available.map((formality) => (
                      <button
                        key={formality}
                        type="button"
                        aria-pressed={photoFormality === formality}
                        onClick={() => setPhotoFormality(formality)}
                        className={cn(
                          "border px-3 py-1.5 text-xs font-semibold",
                          photoFormality === formality ? "border-ink bg-ink text-paper" : "border-line hover:border-ink",
                        )}
                      >
                        {FORMALITY_LABELS[formality]}
                      </button>
                    ))}
                  </div>
                  {request.formality && suggested && !suggested.exact && (
                    <p className="text-xs text-muted">
                      No tienes foto {FORMALITY_LABELS[request.formality]}; se sugiere la {FORMALITY_LABELS[suggested.formality]}.
                    </p>
                  )}
                </fieldset>
              )}

              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-semibold">Prendas que se prueban</legend>
                <ul className="flex flex-col gap-2">
                  {tryOnSequence(request.items, new Set(optionalTryOnSlots(request.items))).map(({ slot, id }) => {
                    const garment = byId.get(id);
                    if (!garment) return null;
                    const base = BASE_SLOTS.includes(slot);
                    const checked = base || optional.has(slot);
                    return (
                      <li key={id}>
                        <label className={cn("flex items-center gap-3 text-sm", base ? "cursor-default" : "cursor-pointer")}>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={base}
                            onChange={() =>
                              setOptional((set) => {
                                const next = new Set(set);
                                if (next.has(slot)) next.delete(slot);
                                else next.add(slot);
                                return next;
                              })
                            }
                            className="size-4 accent-ink"
                          />
                          <span className="relative h-12 w-9 shrink-0 overflow-hidden bg-surface">
                            <Image src={garment.photos[0].thumbUrl} alt="" fill unoptimized sizes="36px" className="object-cover" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-[11px] font-semibold uppercase tracking-wide text-muted">{OUTFIT_SLOT_LABELS[slot]}</span>
                            <span className="line-clamp-1">{garment.name}</span>
                          </span>
                          <span className="text-xs text-muted">{base ? "Siempre" : checked ? "Incluida" : "Opcional"}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
                <p className="text-xs text-muted">Los accesorios no se prueban. Cada prenda es una pasada del probador.</p>
              </fieldset>

              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-semibold">Calidad</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {TRY_ON_MODES.map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={mode === value}
                      onClick={() => setMode(value)}
                      className={cn(
                        "flex flex-col items-start gap-0.5 border px-3 py-2 text-left",
                        mode === value ? "border-ink bg-ink text-paper" : "border-line hover:border-ink",
                      )}
                    >
                      <span className="text-sm font-semibold">{TRY_ON_MODE_INFO[value].label}</span>
                      <span className={cn("text-xs", mode === value ? "text-paper/75" : "text-muted")}>
                        {pluralize(TRY_ON_MODE_INFO[value].credits, "crédito", "créditos")} por prenda · {TRY_ON_MODE_INFO[value].hint}
                      </span>
                    </button>
                  ))}
                </div>
              </fieldset>

              <div className="flex flex-col gap-2 border-t border-line pt-4">
                <p className="text-sm">
                  {pluralize(sequence.length, "prenda", "prendas")} · <strong>{pluralize(estimated, "crédito", "créditos")}</strong> ·{" "}
                  {formatApproxMXN(creditsToUSD(estimated))}
                </p>
                <Button size="lg" onClick={() => void run(0)} disabled={!photo || sequence.length === 0}>
                  <Sparkles className="size-4" /> Probármelo
                </Button>
                <p className="text-xs text-muted">Tarda de 20 a 60 segundos por prenda. Si algo falla, FASHN no lo cobra.</p>
              </div>
            </>
          )}

          {running && (
            <div role="status" aria-live="polite" className="flex flex-col gap-3">
              <p className="flex items-center gap-2 font-display text-lg font-extrabold uppercase tracking-wide">
                <Sparkles className="size-5 text-accent" /> Vistiéndote…
              </p>
              <p className="text-sm">
                Poniendo <strong>{currentGarment?.name ?? "la prenda"}</strong> ({step + 1} de {sequence.length})
              </p>
              <ol className="flex gap-1.5" aria-hidden>
                {sequence.map((piece, index) => (
                  <li key={piece.id} className={cn("h-1.5 flex-1 rounded-full", index < step ? "bg-success" : index === step ? "bg-accent" : "bg-line")} />
                ))}
              </ol>
              <p className="flex items-center gap-1.5 text-xs text-muted">
                <Clock className="size-3.5" /> {elapsed} s · No cierres esta ventana.
              </p>
            </div>
          )}

          {phase === "done" && (
            <div className="flex flex-col gap-3">
              <p className="flex items-center gap-2 font-display text-lg font-extrabold uppercase tracking-wide">
                <Check className="size-5 text-success" /> ¡Listo!
              </p>
              <p className="text-sm">
                Usó {pluralize(credits, "crédito", "créditos")} ({formatApproxMXN(creditsToUSD(credits))}).
              </p>
              {saveState?.kind === "saving" && <p className="text-sm text-muted">Guardando con tu outfit…</p>}
              {saveState?.kind === "saved" && <p className="text-sm text-success">Guardado con tu outfit y en tu probador.</p>}
              {saveState?.kind === "error" && (
                <div className="flex flex-wrap items-center gap-2 text-sm text-danger">
                  {saveState.text}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => image && void save(image, credits, lastModel.current ?? "tryon-max", sequence.map((piece) => piece.id))}
                  >
                    Reintentar
                  </Button>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <Link href="/probador" onClick={onClose} className={buttonClasses({ size: "sm" })}>
                  Ver en el probador
                </Link>
                <Button size="sm" variant="secondary" onClick={onClose}>
                  Cerrar
                </Button>
              </div>
            </div>
          )}

          {phase === "error" && (
            <div className="flex flex-col gap-3">
              <p role="alert" className="flex items-start gap-2 border border-danger/40 bg-danger/5 p-3 text-sm">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" /> {error}
              </p>
              {step > 0 && <p className="text-xs text-muted">Ya se pusieron {pluralize(step, "prenda", "prendas")} ({pluralize(credits, "crédito", "créditos")}).</p>}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => void run(step)}>
                  <RotateCcw className="size-3.5" /> Reintentar{step > 0 ? " desde aquí" : ""}
                </Button>
                {step > 0 && image && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setPhase("done");
                      void save(image, credits, lastModel.current ?? "tryon-max", sequence.slice(0, step).map((piece) => piece.id));
                    }}
                  >
                    Guardar lo que salió
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={onClose}>
                  Cerrar
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** La cabina de la película: cilindro naranja con borde de latón, tubos de neón y la ventana con la foto. */
function Booth({ image, imageKey, running }: { image: string | null; imageKey: string; running: boolean }) {
  return (
    <div className="booth mx-auto w-full max-w-56 sm:max-w-72 md:max-w-none" data-running={running}>
      <span aria-hidden className="booth-tube left-2.5" />
      <span aria-hidden className="booth-tube right-2.5" />
      <div className="booth-window">
        {image ? (
          <div key={imageKey} className="materialize absolute inset-0">
            <Image src={image} alt="Vista previa del try-on" fill unoptimized sizes="(min-width: 768px) 40vw, 80vw" className="object-cover" />
          </div>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center font-mono text-xs uppercase text-crt">Sin foto</div>
        )}
        {running && <div aria-hidden className="crt-sweep" />}
      </div>
    </div>
  );
}
