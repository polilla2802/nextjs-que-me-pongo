"use client";

import { Check, ImagePlus, Trash2, UserRound } from "lucide-react";
import Image from "next/image";
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import { buttonClasses } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { ImagePrepError, prepareBodyPhoto } from "@/lib/client/image";
import { describeSaveError } from "@/lib/data/garments";
import { removeBodyPhoto, uploadBodyPhoto } from "@/lib/data/profile";
import { useProfile } from "@/lib/data/profile-context";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import { FORMALITIES, FORMALITY_LABELS, type Formality } from "@/lib/schemas/enums";
import { getBodyPhotos, type BodyPhoto } from "@/lib/schemas/profile";

const TIPS = [
  "De pie y de frente, de la cabeza a los pies",
  "Fondo liso y buena luz",
  "Brazos un poco separados del cuerpo",
  "Solo tú en la foto",
];

/** Cómo conviene tomar cada foto para que el try-on se vea natural en esa ocasión. */
const SLOT_HINTS: Readonly<Record<Formality, string>> = {
  formal: "Postura recta y un fondo sobrio, como en un evento.",
  semi_formal: "Postura cuidada, como para la oficina o una cena.",
  semi_casual: "Natural, como para salir a comer o a una cita.",
  casual: "Relajada, como en tu día a día.",
};

type Message = { kind: "success" | "warning" | "error"; text: string };

const PICKER = "cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink";

/** Fotos de cuerpo completo para probarse la ropa con IA: una por formalidad (viven en el perfil). */
export function BodyPhotoCard() {
  const user = useCurrentUser();
  const profile = useProfile();
  const sectionRef = useRef<HTMLElement>(null);
  const [busy, setBusy] = useState<{ formality: Formality; text: string } | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<Formality | null>(null);

  // Los enlaces "sube tu foto" llegan a /perfil#foto: la sección aparece después de cargar el perfil.
  const visible = profile.status === "ready" && profile.complete;
  useEffect(() => {
    if (visible && window.location.hash === "#foto") sectionRef.current?.scrollIntoView({ block: "start" });
  }, [visible]);

  useLayoutEffect(
    () => () => {
      setMessage(null);
      setConfirmRemove(null);
    },
    [],
  );

  if (profile.status !== "ready" || !profile.complete) return null;
  const photos = getBodyPhotos(profile.profile);
  const count = FORMALITIES.filter((formality) => photos[formality]).length;

  async function upload(formality: Formality, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setMessage(null);
    setConfirmRemove(null);
    setBusy({ formality, text: "Preparando la foto…" });
    try {
      const image = await prepareBodyPhoto(file);
      setBusy({ formality, text: "Subiendo…" });
      await uploadBodyPhoto(user.uid, formality, image, photos);
      const label = FORMALITY_LABELS[formality];
      setMessage(
        image.width > image.height
          ? { kind: "warning", text: `Foto ${label} guardada, aunque está horizontal: el probador funciona mejor con fotos verticales de cuerpo completo.` }
          : { kind: "success", text: `Foto ${label} guardada.` },
      );
    } catch (error) {
      setMessage({ kind: "error", text: error instanceof ImagePrepError ? error.message : describeSaveError(error) });
    } finally {
      setBusy(null);
    }
  }

  async function remove(formality: Formality) {
    setConfirmRemove(null);
    setMessage(null);
    setBusy({ formality, text: "Quitando…" });
    try {
      await removeBodyPhoto(user.uid, formality, photos);
    } catch (error) {
      setMessage({ kind: "error", text: describeSaveError(error) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section
      ref={sectionRef}
      id="foto"
      aria-labelledby="foto-titulo"
      className="mx-auto flex w-full max-w-3xl scroll-mt-40 flex-col gap-5 border border-line p-5 md:p-7"
    >
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Probador · {count} de 4 fotos</p>
        <h2 id="foto-titulo" className="mt-1 font-display text-xl font-extrabold uppercase tracking-wide">
          Tus fotos de cuerpo completo
        </h2>
        <p className="mt-1 text-sm text-muted">
          La Cabina te prueba cada outfit con la foto de su ocasión. Sube al menos una: si falta alguna, usa la más
          parecida. Solo tú puedes verlas.
        </p>
      </div>

      <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
        {TIPS.map((tip) => (
          <li key={tip} className="flex items-start gap-2">
            <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
            {tip}
          </li>
        ))}
      </ul>

      <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4">
        {FORMALITIES.map((formality) => (
          <PhotoSlot
            key={formality}
            formality={formality}
            photo={photos[formality]}
            busyText={busy?.formality === formality ? busy.text : null}
            disabled={busy != null}
            confirming={confirmRemove === formality}
            onPick={(event) => void upload(formality, event)}
            onAskRemove={() => setConfirmRemove(formality)}
            onCancelRemove={() => setConfirmRemove(null)}
            onRemove={() => void remove(formality)}
          />
        ))}
      </ul>

      {message && (
        <p
          role={message.kind === "error" ? "alert" : "status"}
          className={cn("text-sm", message.kind === "error" ? "text-danger" : message.kind === "warning" ? "text-accent" : "text-success")}
        >
          {message.text}
        </p>
      )}

      <p className="text-xs text-muted">
        Cuando te pruebes un outfit, solo la foto de esa ocasión se envía al servicio de try-on (FASHN) para generar la
        imagen.
      </p>
    </section>
  );
}

type SlotProps = {
  formality: Formality;
  photo: BodyPhoto | undefined;
  busyText: string | null;
  disabled: boolean;
  confirming: boolean;
  onPick: (event: ChangeEvent<HTMLInputElement>) => void;
  onAskRemove: () => void;
  onCancelRemove: () => void;
  onRemove: () => void;
};

function PhotoSlot({ formality, photo, busyText, disabled, confirming, onPick, onAskRemove, onCancelRemove, onRemove }: SlotProps) {
  const label = FORMALITY_LABELS[formality];
  return (
    <li className="flex flex-col gap-2">
      <p className="text-xs font-bold uppercase tracking-wide">{label}</p>
      <div className="relative aspect-3/4 overflow-hidden bg-surface">
        {photo ? (
          <Image src={photo.thumbUrl ?? photo.url} alt={`Tu foto ${label}`} fill unoptimized sizes="(min-width: 640px) 170px, 45vw" className="object-cover" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 p-3 text-center text-muted">
            <UserRound aria-hidden className="size-10" strokeWidth={1.2} />
            <span className="text-[11px]">Sin foto</span>
          </div>
        )}
        {busyText && (
          <div aria-hidden className="scan-overlay absolute inset-0">
            <span className="scan-line" />
          </div>
        )}
        {/* Quitar va sobre la foto: dos botones lado a lado no caben en celulares angostos. */}
        {photo && !confirming && (
          <button
            type="button"
            onClick={onAskRemove}
            disabled={disabled}
            aria-label={`Quitar la foto ${label}`}
            className="absolute right-1.5 top-1.5 flex size-8 items-center justify-center rounded-full bg-paper/90 text-danger shadow-sm hover:bg-paper disabled:opacity-40"
          >
            <Trash2 className="size-4" />
          </button>
        )}
      </div>
      <p className="text-[11px] leading-snug text-muted">{busyText ?? SLOT_HINTS[formality]}</p>

      {confirming ? (
        <div role="alertdialog" aria-label={`Quitar la foto ${label}`} className="flex flex-wrap items-center gap-2 text-xs">
          <span>¿Quitarla?</span>
          <button type="button" onClick={onRemove} className="font-semibold text-danger underline">
            Sí
          </button>
          <button type="button" onClick={onCancelRemove} className="underline">
            No
          </button>
        </div>
      ) : (
        <label
          className={buttonClasses({
            variant: photo ? "secondary" : "primary",
            size: "sm",
            className: cn("w-full", PICKER, disabled && "pointer-events-none opacity-40"),
          })}
        >
          <ImagePlus className="size-3.5" /> {photo ? "Cambiar" : "Subir"}
          <input type="file" accept="image/*" onChange={onPick} disabled={disabled} aria-label={`Subir foto ${label}`} className="sr-only" />
        </label>
      )}
    </li>
  );
}
