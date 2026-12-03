"use client";

import { Check, Copy, Link2Off, Mail, Share2 } from "lucide-react";
import Image from "next/image";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { GradeBadge } from "@/components/ui/grade-badge";
import { Sheet } from "@/components/ui/sheet";
import { analyzeCombo, currentGarmentReview, currentReview, outfitGrade } from "@/lib/cabina/analysis";
import { useToday } from "@/lib/client/use-today";
import { describeSaveError } from "@/lib/data/garments";
import { useProfile } from "@/lib/data/profile-context";
import { deleteShare, findShare, newShareId, saveShare } from "@/lib/data/shares";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import { pluralize } from "@/lib/format";
import { FORMALITY_LABELS, GARMENT_TYPE_NAMES } from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import type { GarmentCombo } from "@/lib/schemas/garment-review";
import type { SavedOutfit } from "@/lib/schemas/outfit";
import type { ProfileDraft } from "@/lib/schemas/profile";
import { garmentShareData, outfitShareData, shareCover, type ComboRating, type ShareData } from "@/lib/schemas/share";
import type { TryOnRecord } from "@/lib/schemas/tryon";
import { isLocalOrigin, shareLinks, shareMessage, shareUrl, type ShareNetwork } from "@/lib/share-links";
import { FacebookIcon, PinterestIcon, TelegramIcon, WhatsAppIcon, XIcon } from "./brand-icons";

type Props = {
  onClose: () => void;
  /** Todo el clóset (con las archivadas): las prendas del outfit o de los outfits que propuso el estilista. */
  byId: ReadonlyMap<string, Garment>;
} & (
  | { kind: "garment"; garment: Garment }
  | {
      kind: "outfit";
      outfit: SavedOutfit;
      /** La foto del probador de sus prendas actuales: solo se comparte si la persona lo elige. */
      tryOn: TryOnRecord | null;
    }
);

type LinkState = { status: "preparing" } | { status: "ready"; id: string } | { status: "removed" } | { status: "error"; message: string };

/** Lo que lleva el link: la foto del probador (solo de un outfit; apagada si no la eliges) y el análisis del estilista (prendido). */
type ShareChoices = { withTryOn: boolean; withAnalysis: boolean };

const NO_PROFILE: ProfileDraft = {};

const DEFAULT_CHOICES: ShareChoices = { withTryOn: false, withAnalysis: true };

type PublishResult = { link: LinkState; choices: ShareChoices };

/**
 * Reusa el link que ya tenga la prenda u outfit, con los datos de ahora y lo que se eligió para él
 * (foto del probador y análisis), o crea uno con `idForNew`.
 */
async function publishShare(
  uid: string,
  refId: string,
  idForNew: string,
  canIncludeTryOn: boolean,
  dataFor: (choices: ShareChoices) => ShareData,
): Promise<PublishResult> {
  try {
    const existing = await findShare(uid, refId);
    const choices: ShareChoices = {
      withTryOn: canIncludeTryOn && Boolean(existing?.withTryOn),
      withAnalysis: existing?.withAnalysis ?? DEFAULT_CHOICES.withAnalysis,
    };
    const id = existing?.id ?? idForNew;
    await saveShare(id, dataFor(choices), existing != null);
    return { link: { status: "ready", id }, choices };
  } catch (error) {
    return { link: { status: "error", message: describeSaveError(error) }, choices: DEFAULT_CHOICES };
  }
}

const NETWORKS: ReadonlyArray<{ id: ShareNetwork; label: string; icon: ReactNode }> = [
  { id: "whatsapp", label: "WhatsApp", icon: <WhatsAppIcon className="size-6 text-[#25D366]" /> },
  { id: "facebook", label: "Facebook", icon: <FacebookIcon className="size-6 text-[#1877F2]" /> },
  { id: "x", label: "X", icon: <XIcon className="size-5 text-ink" /> },
  { id: "telegram", label: "Telegram", icon: <TelegramIcon className="size-6 text-[#26A5E4]" /> },
  { id: "pinterest", label: "Pinterest", icon: <PinterestIcon className="size-6 text-[#E60023]" /> },
  { id: "email", label: "Correo", icon: <Mail className="size-5" /> },
];

/**
 * "Compartir": crea (o reusa) un link público de la prenda o el outfit y da las opciones para mandarlo:
 * WhatsApp, redes, correo, el menú del celular o copiar el link. Se monta al abrirse y se desmonta al cerrarse.
 */
export function ShareDialog(props: Props) {
  const user = useCurrentUser();
  const profileState = useProfile();
  const today = useToday();
  const [firstId] = useState(newShareId);
  const [link, setLink] = useState<LinkState>({ status: "preparing" });
  const [choices, setChoices] = useState<ShareChoices>(DEFAULT_CHOICES);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [copy, setCopy] = useState<"idle" | "done" | "failed">("idle");
  const inputRef = useRef<HTMLInputElement>(null);

  const isGarment = props.kind === "garment";
  const refId = isGarment ? props.garment.id : props.outfit.id;
  const title = isGarment ? props.garment.name : props.outfit.title;
  const canIncludeTryOn = props.kind === "outfit" && props.tryOn != null;
  const profile = profileState.status === "ready" ? profileState.profile : NO_PROFILE;
  // El análisis del estilista solo se comparte si corresponde a la prenda o al outfit como está ahora.
  const outfitReview = props.kind === "outfit" ? currentReview(props.outfit, props.byId) : null;
  const garmentReview = props.kind === "garment" ? currentGarmentReview(props.garment) : null;
  const reviewGrade = outfitReview
    ? { grade: outfitReview.grade, ok: outfitReview.rulesOk }
    : garmentReview
      ? { grade: garmentReview.grade, ok: true }
      : null;
  const savedReview = props.kind === "outfit" ? props.outfit.analysis : props.garment.analysis;
  const staleReview = savedReview != null && reviewGrade == null;

  /** Cada outfit que propuso el estilista con la prenda, calificado con el clóset de ahora: el mismo número que en la app. */
  function rateCombo(combo: GarmentCombo): ComboRating | null {
    if (props.kind !== "garment") return null;
    const check = analyzeCombo(combo.items, props.byId, props.garment.formality, { today, profile });
    return check ? { grade: outfitGrade(check), ok: check.ok } : null;
  }

  function dataFor({ withTryOn, withAnalysis }: ShareChoices): ShareData {
    return props.kind === "garment"
      ? garmentShareData(user.uid, props.garment, props.byId, { review: garmentReview, hideAnalysis: !withAnalysis, rateCombo })
      : outfitShareData(user.uid, props.outfit, props.byId, {
          tryOn: withTryOn ? props.tryOn : null,
          review: outfitReview,
          hideAnalysis: !withAnalysis,
        });
  }

  function apply(result: PublishResult) {
    setChoices(result.choices);
    setLink(result.link);
  }

  /** Cambia lo que lleva el link (foto del probador o análisis) y lo vuelve a publicar. */
  function choose(next: ShareChoices) {
    if (link.status !== "ready") return;
    const { id } = link;
    void run(async () => {
      await saveShare(id, dataFor(next), true);
      setChoices(next);
    });
  }

  const publishOnOpen = useEffectEvent(() => publishShare(user.uid, refId, firstId, canIncludeTryOn, dataFor));
  useEffect(() => {
    // Si esto corre dos veces (modo estricto en desarrollo), las dos usan el mismo id: no se crean dos links.
    let active = true;
    void publishOnOpen().then((result) => {
      if (active) apply(result);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (copy !== "done") return;
    const timer = setTimeout(() => setCopy("idle"), 2500);
    return () => clearTimeout(timer);
  }, [copy]);

  async function run(action: () => Promise<void>) {
    setSaving(true);
    setNotice(null);
    try {
      await action();
    } catch (error) {
      setNotice(describeSaveError(error));
    } finally {
      setSaving(false);
    }
  }

  function retry() {
    setLink({ status: "preparing" });
    void publishShare(user.uid, refId, firstId, canIncludeTryOn, dataFor).then(apply);
  }

  function createAgain() {
    setLink({ status: "preparing" });
    // Con un id nuevo: el link anterior no vuelve a funcionar.
    void publishShare(user.uid, refId, newShareId(), canIncludeTryOn, dataFor).then(apply);
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopy("done");
    } catch {
      // Sin permiso para el portapapeles (p. ej. abriendo la app por la IP de tu red): queda seleccionado.
      inputRef.current?.select();
      setCopy("failed");
    }
  }

  const origin = (process.env.NEXT_PUBLIC_SITE_URL?.trim() || (typeof window === "undefined" ? "" : window.location.origin)).replace(/\/+$/, "");
  const url = link.status === "ready" ? shareUrl(link.id, origin) : "";
  const message = shareMessage(props.kind, title);
  const shown = dataFor(choices);
  const preview = shareCover(shown);
  const links = link.status === "ready" ? shareLinks({ url, text: message, image: preview?.url }) : null;
  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const subtitle = isGarment
    ? `${GARMENT_TYPE_NAMES[props.garment.type]} · ${FORMALITY_LABELS[props.garment.formality]}`
    : [pluralize(shown.outfit?.pieces.length ?? 0, "prenda", "prendas"), props.outfit.formality && FORMALITY_LABELS[props.outfit.formality]]
        .filter(Boolean)
        .join(" · ");

  return (
    <Sheet open onClose={props.onClose} title={isGarment ? "Compartir prenda" : "Compartir outfit"} placement="center">
      <div className="flex flex-col gap-5">
        <div className="flex gap-3">
          <div className="relative h-20 w-15 shrink-0 overflow-hidden bg-surface">
            {preview && <Image src={preview.thumbUrl} alt="" fill unoptimized sizes="60px" className="object-cover" />}
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-accent">{subtitle}</p>
            <p className="line-clamp-2 font-semibold leading-snug">{title}</p>
            <p className="mt-1 text-xs text-muted">
              {isGarment
                ? "Tu amigo verá sus fotos y su ficha. No verá el precio, la talla, su estado ni cuántas veces la usaste."
                : "Tu amigo verá sus prendas y para qué es. No verá cuántas veces lo usaste."}
            </p>
          </div>
        </div>

        {reviewGrade && link.status !== "removed" && (
          <label className="flex cursor-pointer items-start gap-2.5 border border-line p-3 text-sm has-disabled:cursor-default">
            <input
              type="checkbox"
              checked={choices.withAnalysis}
              disabled={link.status !== "ready" || saving}
              onChange={(event) => choose({ ...choices, withAnalysis: event.target.checked })}
              className="mt-0.5 size-4 shrink-0 accent-ink"
            />
            <span>
              <span className="flex flex-wrap items-center gap-1.5 font-semibold">
                Incluir el análisis del estilista
                <GradeBadge grade={reviewGrade.grade} ok={reviewGrade.ok} />
              </span>
              <span className="block text-xs text-muted">
                {isGarment
                  ? "Su calificación, sus comentarios y sus outfits con tu clóset, como los ves tú. Pueden mencionar tu cuerpo, tu tono de piel o el estado de la prenda."
                  : "Su calificación y sus comentarios, como los ves tú. Pueden mencionar tu cuerpo o tu tono de piel."}
              </span>
            </span>
          </label>
        )}

        {staleReview && link.status !== "removed" && (
          <p className="border-l-2 border-brass bg-cream/40 px-3 py-2 text-xs">
            {isGarment
              ? "El análisis del estilista es de antes de que cambiaras esta prenda, así que no se comparte. Vuelve a analizarla para incluirlo."
              : "El análisis del estilista es de antes de que cambiaras este outfit, así que no se comparte. Vuelve a analizarlo para incluirlo."}
          </p>
        )}

        {canIncludeTryOn && link.status !== "removed" && (
          <label className="flex cursor-pointer items-start gap-2.5 border border-line p-3 text-sm has-disabled:cursor-default">
            <input
              type="checkbox"
              checked={choices.withTryOn}
              disabled={link.status !== "ready" || saving}
              onChange={(event) => choose({ ...choices, withTryOn: event.target.checked })}
              className="mt-0.5 size-4 shrink-0 accent-ink"
            />
            <span>
              <span className="font-semibold">Incluir mi foto del probador</span>
              <span className="block text-xs text-muted">Así ve cómo te queda puesto. Aparece tu cuerpo, por eso no va si no lo eliges.</span>
            </span>
          </label>
        )}

        {link.status === "error" ? (
          <div role="alert" className="flex flex-col items-start gap-3 border border-danger/40 bg-danger/5 p-3 text-sm">
            <p>No se pudo crear el link. {link.message}</p>
            <Button size="sm" variant="secondary" onClick={retry}>
              Reintentar
            </Button>
          </div>
        ) : link.status === "removed" ? (
          <div role="status" className="flex flex-col items-start gap-3 border border-line p-3 text-sm">
            <p>Listo: el link dejó de funcionar. Quien lo abra verá que ya no está disponible.</p>
            <Button size="sm" onClick={createAgain}>
              Crear un link nuevo
            </Button>
          </div>
        ) : (
          <>
            <ul aria-label="Compartir en" className="grid grid-cols-4 gap-x-2 gap-y-4">
              {NETWORKS.map((network) => (
                <li key={network.id}>
                  <NetworkLink href={links?.[network.id]} label={network.label} icon={network.icon} newTab={network.id !== "email"} />
                </li>
              ))}
              {canNativeShare && (
                <li>
                  <button
                    type="button"
                    disabled={link.status !== "ready"}
                    onClick={() => void navigator.share({ title, text: message, url }).catch(() => undefined)}
                    className="group flex w-full flex-col items-center gap-1.5 disabled:opacity-40"
                  >
                    <NetworkCircle>
                      <Share2 className="size-5" />
                    </NetworkCircle>
                    <span className="text-[11px] font-semibold">Más</span>
                  </button>
                </li>
              )}
            </ul>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="share-link" className="text-xs font-semibold uppercase tracking-wide">
                Link
              </label>
              <div className="flex">
                <input
                  id="share-link"
                  ref={inputRef}
                  readOnly
                  value={link.status === "ready" ? url : "Preparando el link…"}
                  onFocus={(event) => event.currentTarget.select()}
                  className="h-11 min-w-0 flex-1 border border-r-0 border-ink/70 bg-surface px-3 font-mono text-xs text-ink"
                />
                <Button onClick={() => void copyLink(url)} disabled={link.status !== "ready"} className="shrink-0">
                  {copy === "done" ? <Check className="size-4" /> : <Copy className="size-4" />}
                  {copy === "done" ? "Copiado" : "Copiar"}
                </Button>
              </div>
              <p role="status" className="text-xs text-muted">
                {copy === "failed" ? "No se pudo copiar solo: ya quedó seleccionado, cópialo tú." : copy === "done" ? "Listo, ya puedes pegarlo." : ""}
              </p>
            </div>

            {origin && isLocalOrigin(origin) && (
              <p className="border-l-2 border-brass bg-cream/40 px-3 py-2 text-xs">
                Tu amigo todavía no podrá abrirlo: la app corre en tu compu ({origin.replace(/^https?:\/\//, "")}). Funcionará cuando la
                publiques en internet; para probar ya, abre el link aquí mismo.
              </p>
            )}

            {link.status === "ready" && (
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line pt-3 text-xs text-muted">
                <span className="min-w-0 flex-1">
                  {saving ? "Guardando…" : `El link muestra ${isGarment ? "la prenda" : "el outfit"} como está ahora. Si lo cambias, vuelve a abrir Compartir para actualizarlo.`}
                </span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    void run(async () => {
                      await deleteShare(link.id);
                      setLink({ status: "removed" });
                    })
                  }
                  className="flex items-center gap-1 font-semibold text-danger hover:underline disabled:opacity-40"
                >
                  <Link2Off className="size-3.5" /> Dejar de compartir
                </button>
              </div>
            )}
          </>
        )}

        {notice && (
          <p role="alert" className="text-sm text-danger">
            {notice}
          </p>
        )}
      </div>
    </Sheet>
  );
}

function NetworkCircle({ children }: { children: ReactNode }) {
  return (
    <span className="flex size-12 items-center justify-center rounded-full border border-line bg-paper transition-colors group-hover:border-ink">
      {children}
    </span>
  );
}

function NetworkLink({ href, label, icon, newTab }: { href: string | undefined; label: string; icon: ReactNode; newTab: boolean }) {
  const content = (
    <>
      <NetworkCircle>{icon}</NetworkCircle>
      <span className="text-[11px] font-semibold">{label}</span>
    </>
  );
  if (!href) {
    return (
      <span aria-disabled="true" className="flex flex-col items-center gap-1.5 opacity-40">
        {content}
      </span>
    );
  }
  return (
    <a
      href={href}
      target={newTab ? "_blank" : undefined}
      rel={newTab ? "noopener noreferrer" : undefined}
      aria-label={`Compartir por ${label}`}
      className="group flex flex-col items-center gap-1.5"
    >
      {content}
    </a>
  );
}
