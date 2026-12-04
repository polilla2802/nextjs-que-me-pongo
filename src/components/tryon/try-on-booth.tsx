"use client";

import { Check, Clock, Loader2, RotateCcw, Sparkles, TriangleAlert, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { AiRequestError, checkTryOnStep, describeAiError, startTryOnStep } from "@/lib/client/ai-fetch";
import { ImagePrepError, isBlankTryOnImage } from "@/lib/client/image";
import { describeSaveError } from "@/lib/data/garments";
import { useGarments } from "@/lib/data/garments-context";
import { useProfile } from "@/lib/data/profile-context";
import { saveTryOn } from "@/lib/data/tryons";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import { formatApproxMXN, pluralize } from "@/lib/format";
import { FORMALITIES, FORMALITY_LABELS, type Formality } from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import { EMPTY_OUTFIT, OUTFIT_SLOT_LABELS, type OutfitItems, type OutfitSlot } from "@/lib/schemas/outfit";
import { bodyPhotoFor, getBodyPhotos } from "@/lib/schemas/profile";
import {
  BASE_SLOTS,
  creditsToUSD,
  estimateTryOnCredits,
  optionalTryOnSlots,
  TRY_ON_MODE_INFO,
  TRY_ON_MODES,
  TRY_ON_STATUS_LABELS,
  tryOnSequence,
  type TryOnMode,
  type TryOnStepRequest,
  type TryOnWaitingStatus,
} from "@/lib/schemas/tryon";
import { isProductTryOn, useTryOn, type TryOnProduct, type TryOnRequest } from "@/lib/store/try-on";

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

/** Estado de cada prenda en la cabina de prueba. */
type StepState =
  | { kind: "pending" }
  | { kind: "sending" }
  | { kind: "waiting"; status: TryOnWaitingStatus; since: number }
  | { kind: "done"; creditsUsed: number; seconds: number }
  | { kind: "failed"; message: string };

/** Trabajo en curso en FASHN: si tarda o se corta la conexión, se sigue esperando el mismo (no se cobra doble). */
type Pending = { predictionId: string; token: string };

const POLL_MS = 2000;
/** Después de esto se pregunta si seguir esperando (FASHN no se puede cancelar: seguiría y cobraría). */
const MAX_WAIT_MS = 5 * 60_000;
const MAX_POLL_FAILURES = 5;

/** Hora actual (fuera del componente: solo se usa en manejadores y efectos, no al renderizar). */
function currentTime(): number {
  return Date.now();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

const NO_GARMENTS: ReadonlyMap<string, Garment> = new Map();

/** Una prenda que pone la cabina: de tu clóset o la foto de un producto de SHEIN. */
type BoothPiece = { key: string; slot: OutfitSlot; name: string; thumbUrl: string; garment: TryOnStepRequest["garment"] };

/** Las prendas del outfit que se pueden probar (la base y las opcionales), en el orden en que se ponen. */
function outfitPieces(items: OutfitItems, byId: ReadonlyMap<string, Garment>): BoothPiece[] {
  return tryOnSequence(items, new Set(optionalTryOnSlots(items))).flatMap(({ slot, id }) => {
    const garment = byId.get(id);
    if (!garment) return [];
    const main = garment.photos[0];
    return [
      {
        key: id,
        slot,
        name: garment.name,
        thumbUrl: main.thumbUrl,
        garment: { url: main.url, category: garment.category, type: garment.type, view: main.view, printPlacement: garment.printPlacement },
      },
    ];
  });
}

/** El producto de SHEIN: una sola pasada con la foto que subió la persona (de frente y sin datos del estampado). */
function productPiece(product: TryOnProduct): BoothPiece[] {
  if (product.category === "accessory") return [];
  return [
    {
      key: `shein-${product.listId}-${product.suggestionId}`,
      slot: product.category,
      name: product.name,
      thumbUrl: product.photo.thumbUrl,
      garment: { url: product.photo.url, category: product.category, type: product.type, view: "frente", printPlacement: "ninguno" },
    },
  ];
}

function BoothSession({ request, onClose, onLock }: { request: TryOnRequest; onClose: () => void; onLock: (locked: boolean) => void }) {
  const user = useCurrentUser();
  const profileState = useProfile();
  const garmentsState = useGarments();
  const profile = profileState.status === "ready" ? profileState.profile : {};
  const photos = getBodyPhotos(profile);
  const available = FORMALITIES.filter((formality) => photos[formality]);
  const byId = garmentsState.status === "ready" ? garmentsState.byId : NO_GARMENTS;
  const product = isProductTryOn(request) ? request.product : null;
  const outfitRequest = isProductTryOn(request) ? null : request;
  const items = outfitRequest?.items ?? EMPTY_OUTFIT;

  const suggested = bodyPhotoFor(photos, request.formality ?? "casual");
  const [photoFormality, setPhotoFormality] = useState<Formality | null>(suggested?.formality ?? null);
  const [mode, setMode] = useState<TryOnMode>("balanced");
  const [optional, setOptional] = useState<Set<OutfitSlot>>(() => new Set(optionalTryOnSlots(items).filter((slot) => slot === "outerwear")));
  const [phase, setPhase] = useState<Phase>("setup");
  const [steps, setSteps] = useState<StepState[]>([]);
  const [image, setImage] = useState<string | null>(null);
  const [credits, setCredits] = useState(0);
  /** `charged`: FASHN sí cobró el intento (terminó, pero la foto llegó en blanco). */
  const [error, setError] = useState<{ message: string; index: number; resumable: Pending | null; charged?: boolean } | null>(null);
  const [saveState, setSaveState] = useState<{ kind: "saving" | "saved" | "error"; text?: string; id?: string } | null>(null);
  /** Reloj para mostrar cuántos segundos lleva la prenda en curso. */
  const [now, setNow] = useState(0);
  const lastModel = useRef<string | null>(null);
  const alive = useRef(true);

  const photo = photoFormality ? photos[photoFormality] : undefined;
  // Todas las que se pueden probar; el producto de SHEIN y la base del outfit van siempre.
  const candidates = useMemo(() => (product ? productPiece(product) : outfitPieces(items, byId)), [product, items, byId]);
  const required = (piece: BoothPiece) => product != null || BASE_SLOTS.includes(piece.slot);
  const sequence = useMemo(
    () => candidates.filter((piece) => product != null || BASE_SLOTS.includes(piece.slot) || optional.has(piece.slot)),
    [candidates, product, optional],
  );
  const estimated = estimateTryOnCredits(mode, sequence.length);
  const running = phase === "running";
  const doneCount = steps.filter((state) => state.kind === "done").length;
  const currentIndex = steps.findIndex((state) => state.kind === "sending" || state.kind === "waiting");

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(currentTime()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => {
    onLock(running);
    return () => onLock(false);
  }, [running, onLock]);

  function updateStep(index: number, next: StepState) {
    setSteps((list) => list.map((state, position) => (position === index ? next : state)));
  }

  async function save(finalImage: string, usedCredits: number, model: string, garmentIds: string[]) {
    setSaveState({ kind: "saving" });
    try {
      const id = await saveTryOn(user.uid, {
        outfitId: outfitRequest?.outfitId ?? null,
        product: product ? { listId: product.listId, suggestionId: product.suggestionId, name: product.name } : null,
        image: finalImage,
        title: request.title,
        items,
        // Un producto de SHEIN no es una prenda de tu clóset.
        garmentIds: product ? [] : garmentIds,
        formality: request.formality,
        bodyFormality: photoFormality,
        source: outfitRequest?.source ?? "shein",
        model,
        mode,
        creditsUsed: usedCredits,
      });
      setSaveState({ kind: "saved", id });
    } catch (failure) {
      setSaveState({ kind: "error", text: failure instanceof ImagePrepError ? failure.message : describeSaveError(failure) });
    }
  }

  /** Consulta la prenda cada pocos segundos hasta que FASHN termine (sin peticiones largas que se cuelguen). */
  async function waitForStep(
    index: number,
    pending: Pending,
  ): Promise<{ ok: true; image: string; creditsUsed: number; seconds: number } | { ok: false; message: string; resumable: boolean }> {
    const since = currentTime();
    setNow(since);
    updateStep(index, { kind: "waiting", status: "starting", since });
    let failures = 0;
    await sleep(POLL_MS);
    while (alive.current) {
      if (currentTime() - since > MAX_WAIT_MS) {
        return {
          ok: false,
          resumable: true,
          message: "FASHN está tardando más de lo normal con esta prenda. Puedes seguir esperando: no se cobra doble.",
        };
      }
      try {
        const status = await checkTryOnStep({ predictionId: pending.predictionId, token: pending.token, mode });
        failures = 0;
        if (status.status === "completed") {
          return { ok: true, image: status.image, creditsUsed: status.creditsUsed, seconds: Math.round((currentTime() - since) / 1000) };
        }
        if (status.status === "failed") return { ok: false, resumable: false, message: status.message };
        updateStep(index, { kind: "waiting", status: status.status, since });
      } catch (failure) {
        // Errores definitivos (firma inválida, llave mal configurada) no se reintentan.
        if (failure instanceof AiRequestError && (failure.status === 403 || failure.code === "AI_MISCONFIGURED")) {
          return { ok: false, resumable: false, message: describeAiError(failure) };
        }
        failures += 1;
        if (failures >= MAX_POLL_FAILURES) {
          return {
            ok: false,
            resumable: true,
            message: "Se perdió la conexión con el servidor. La prenda sigue en FASHN: toca «Seguir esperando».",
          };
        }
      }
      await sleep(POLL_MS);
    }
    return { ok: false, resumable: true, message: "Se interrumpió la espera." };
  }

  /**
   * Pone las prendas una por una desde `from`; cada paso usa el resultado anterior como foto.
   * Con `resume` se sigue esperando un trabajo que ya está en FASHN (no se inicia otro ni se cobra doble).
   */
  async function run(from: number, resume?: Pending) {
    if (!photo || !sequence.length) return;
    setPhase("running");
    setError(null);
    let current = from === 0 ? null : image;
    // Lo cobrado en esta cabina, aunque se reintente desde la primera prenda (un intento en blanco sí se cobra).
    let total = credits;
    if (from === 0) {
      setImage(null);
      setSteps(sequence.map((): StepState => ({ kind: "pending" })));
    }
    for (let index = from; index < sequence.length; index += 1) {
      const piece = sequence[index];
      let pending: Pending;
      if (resume && index === from) {
        pending = resume;
      } else {
        updateStep(index, { kind: "sending" });
        try {
          const started = await startTryOnStep({
            model: current ? { kind: "previous", image: current } : { kind: "photo", url: photo.url },
            garment: piece.garment,
            mode,
          });
          lastModel.current = started.model;
          pending = { predictionId: started.predictionId, token: started.token };
        } catch (failure) {
          const message = describeAiError(failure);
          updateStep(index, { kind: "failed", message });
          setError({ message, index, resumable: null });
          setPhase("error");
          return;
        }
      }
      const outcome = await waitForStep(index, pending);
      if (!alive.current) return;
      if (!outcome.ok) {
        updateStep(index, { kind: "failed", message: outcome.message });
        setError({ message: outcome.message, index, resumable: outcome.resumable ? pending : null });
        setPhase("error");
        return;
      }
      total += outcome.creditsUsed;
      // Si FASHN la devolvió en blanco, no se viste encima de ella ni se guarda: se queda la foto de la prenda anterior.
      const blank = await isBlankTryOnImage(outcome.image);
      if (!alive.current) return;
      if (blank) {
        const message =
          index > 0
            ? "FASHN devolvió esta prenda en blanco. Puedes intentarla de nuevo o guardar lo que salió hasta la prenda anterior."
            : "FASHN devolvió la foto en blanco. Puedes intentarlo de nuevo.";
        console.warn(`[probador] FASHN devolvió en blanco la prenda ${index + 1} (${pending.predictionId})`);
        setCredits(total);
        updateStep(index, { kind: "failed", message });
        setError({ message, index, resumable: null, charged: true });
        setPhase("error");
        return;
      }
      current = outcome.image;
      setImage(current);
      setCredits(total);
      updateStep(index, { kind: "done", creditsUsed: outcome.creditsUsed, seconds: outcome.seconds });
    }
    setPhase("done");
    if (current) void save(current, total, lastModel.current ?? "tryon-max", sequence.map((piece) => piece.key));
  }

  const windowImage = image ?? photo?.url ?? null;
  const doneIds = sequence.filter((_, index) => steps[index]?.kind === "done").map((piece) => piece.key);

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
        <Booth image={windowImage} imageKey={image ? `paso-${doneCount}` : "foto"} running={running} />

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
                <legend className="mb-2 text-sm font-semibold">{product ? "Lo que te pruebas" : "Prendas que se prueban"}</legend>
                <ul className="flex flex-col gap-2">
                  {candidates.map((piece) => {
                    const base = required(piece);
                    const checked = base || optional.has(piece.slot);
                    return (
                      <li key={piece.key}>
                        <label className={cn("flex items-center gap-3 text-sm", base ? "cursor-default" : "cursor-pointer")}>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={base}
                            onChange={() =>
                              setOptional((set) => {
                                const next = new Set(set);
                                if (next.has(piece.slot)) next.delete(piece.slot);
                                else next.add(piece.slot);
                                return next;
                              })
                            }
                            className="size-4 accent-ink"
                          />
                          <span className="relative h-12 w-9 shrink-0 overflow-hidden bg-surface">
                            <Image src={piece.thumbUrl} alt="" fill unoptimized sizes="36px" className="object-cover" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-[11px] font-semibold uppercase tracking-wide text-muted">
                              {product ? "De SHEIN" : OUTFIT_SLOT_LABELS[piece.slot]}
                            </span>
                            <span className="line-clamp-1">{piece.name}</span>
                          </span>
                          <span className="text-xs text-muted">{base ? "Siempre" : checked ? "Incluida" : "Opcional"}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
                <p className="text-xs text-muted">
                  {product
                    ? "Se prueba sobre tu foto: lo demás que traes puesto en ella se queda igual."
                    : "Los accesorios no se prueban. Cada prenda es una pasada del probador."}
                </p>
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

          {phase !== "setup" && <StepsList sequence={sequence} steps={steps} now={now} />}

          {running && (
            <div role="status" aria-live="polite" className="flex flex-col gap-2">
              <p className="flex items-center gap-2 font-display text-lg font-extrabold uppercase tracking-wide">
                <Sparkles className="size-5 text-accent" /> Vistiéndote…
              </p>
              <p className="text-sm">
                Prenda {Math.max(currentIndex, 0) + 1} de {sequence.length}. Cada una tarda de 20 s a 2 min según la fila de FASHN.
              </p>
              <p className="text-xs text-muted">No cierres esta ventana: FASHN termina y cobra la prenda en curso aunque la cierres.</p>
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
              {saveState?.kind === "saving" && (
                <p className="text-sm text-muted">{product ? "Guardando en tu probador…" : "Guardando con tu outfit…"}</p>
              )}
              {saveState?.kind === "saved" && (
                <p className="text-sm text-success">
                  {product ? "Guardado en tu probador y en tu lista de SHEIN." : "Guardado con tu outfit y en tu probador."}
                </p>
              )}
              {saveState?.kind === "error" && (
                <div className="flex flex-wrap items-center gap-2 text-sm text-danger">
                  {saveState.text}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => image && void save(image, credits, lastModel.current ?? "tryon-max", doneIds)}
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

          {phase === "error" && error && (
            <div className="flex flex-col gap-3">
              <p role="alert" className="flex items-start gap-2 border border-danger/40 bg-danger/5 p-3 text-sm">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" /> {error.message}
              </p>
              <div className="flex flex-wrap gap-2">
                {error.resumable ? (
                  <Button size="sm" onClick={() => error.resumable && void run(error.index, error.resumable)}>
                    <Clock className="size-3.5" /> Seguir esperando
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => void run(error.index)}>
                    <RotateCcw className="size-3.5" /> Reintentar esta prenda
                  </Button>
                )}
                {doneCount > 0 && image && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setPhase("done");
                      void save(image, credits, lastModel.current ?? "tryon-max", doneIds);
                    }}
                  >
                    Guardar lo que salió
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={onClose}>
                  Cerrar
                </Button>
              </div>
              {error.resumable ? (
                <p className="text-xs text-muted">FASHN no se puede cancelar: si cierras, termina esta prenda y la cobra.</p>
              ) : error.charged ? (
                <p className="text-xs text-muted">
                  FASHN sí cobró este intento ({pluralize(credits, "crédito", "créditos")} en total hasta ahora). Volver a intentarlo
                  cuesta lo mismo que la primera vez.
                </p>
              ) : (
                <p className="text-xs text-muted">Los intentos que fallan en FASHN no se cobran.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function describeStep(state: StepState, now: number): string {
  switch (state.kind) {
    case "pending":
      return "Pendiente";
    case "sending":
      return "Enviando fotos…";
    case "waiting":
      return `${TRY_ON_STATUS_LABELS[state.status]}… ${Math.max(0, Math.round((now - state.since) / 1000))} s`;
    case "done":
      return `Lista · ${pluralize(state.creditsUsed, "crédito", "créditos")} · ${state.seconds} s`;
    case "failed":
      return "No se pudo";
  }
}

/** Avance prenda por prenda: pendiente, enviando, en la fila de FASHN, vistiéndote, lista. */
function StepsList({ sequence, steps, now }: { sequence: ReadonlyArray<BoothPiece>; steps: ReadonlyArray<StepState>; now: number }) {
  return (
    <ol aria-label="Avance" className="flex flex-col gap-2.5">
      {sequence.map((piece, index) => {
        const state = steps[index] ?? { kind: "pending" };
        const busy = state.kind === "sending" || state.kind === "waiting";
        return (
          <li key={piece.key} className="flex items-center gap-3">
            <span
              aria-hidden
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold",
                state.kind === "done" && "border-success bg-success text-paper",
                state.kind === "failed" && "border-danger bg-danger text-paper",
                busy && "border-accent text-accent",
                state.kind === "pending" && "border-line text-muted",
              )}
            >
              {state.kind === "done" ? (
                <Check className="size-3.5" />
              ) : state.kind === "failed" ? (
                <X className="size-3.5" />
              ) : busy ? (
                <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />
              ) : (
                index + 1
              )}
            </span>
            <span className="relative h-10 w-8 shrink-0 overflow-hidden bg-surface">
              <Image src={piece.thumbUrl} alt="" fill unoptimized sizes="32px" className="object-cover" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-1 text-sm">{piece.name}</span>
              <span className={cn("block text-xs tabular-nums", state.kind === "failed" ? "text-danger" : "text-muted")}>
                {describeStep(state, now)}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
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
