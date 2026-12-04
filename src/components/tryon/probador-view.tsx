"use client";

import { Camera, ExternalLink, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useLayoutEffect, useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { PageSkeleton } from "@/components/ui/skeletons";
import { useToday } from "@/lib/client/use-today";
import { describeSaveError } from "@/lib/data/garments";
import { useGarments } from "@/lib/data/garments-context";
import { useSavedOutfits } from "@/lib/data/outfits";
import { useProfile } from "@/lib/data/profile-context";
import { deleteTryOn, useTryOns } from "@/lib/data/tryons";
import { formatShortDate, localDateKey } from "@/lib/dates";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import { formatApproxMXN, pluralize } from "@/lib/format";
import { FORMALITY_LABELS } from "@/lib/schemas/enums";
import { getBodyPhotos } from "@/lib/schemas/profile";
import { monthlySpend, TRY_ON_MODE_INFO, tryOnMatchesOutfit, type TryOnRecord } from "@/lib/schemas/tryon";
import { OutdatedTryOnBadge } from "./outdated-badge";

/** Probador: galería de try-ons, gasto del mes y estado de las fotos de cuerpo completo. */
export function ProbadorView() {
  const user = useCurrentUser();
  const state = useTryOns(user.uid);
  const outfits = useSavedOutfits(user.uid);
  const profile = useProfile();
  const garments = useGarments();
  const today = useToday();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(
    () => () => {
      setConfirmId(null);
      setError(null);
    },
    [],
  );

  if (state.status === "loading") return <PageSkeleton />;
  if (state.status === "error") {
    return (
      <EmptyState icon={TriangleAlert} title="Algo salió mal">
        {state.message}
      </EmptyState>
    );
  }

  const photoCount = profile.status === "ready" ? Object.values(getBodyPhotos(profile.profile)).filter(Boolean).length : 0;
  const spend = monthlySpend(state.tryOns, today);
  const byId = garments.status === "ready" ? garments.byId : null;
  // Prendas actuales de cada outfit, para marcar las fotos que quedaron desactualizadas al editarlo.
  const outfitItems = outfits.status === "ready" ? new Map(outfits.outfits.map((outfit) => [outfit.id, outfit.items])) : null;

  async function remove(record: TryOnRecord) {
    setConfirmId(null);
    setBusyId(record.id);
    setError(null);
    try {
      await deleteTryOn(user.uid, record);
    } catch (failure) {
      setError(describeSaveError(failure));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-wide md:text-3xl">Probador</h1>
        <p className="mt-1 text-sm text-muted">
          Así te quedan tus outfits y lo que encontraste en SHEIN, generados con IA a partir de tus fotos.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="border border-line p-4">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Este mes</p>
          <p className="mt-1 font-display text-2xl font-extrabold">{spend.usd > 0 ? formatApproxMXN(spend.usd) : "$0 MXN"}</p>
          <p className="text-sm text-muted">
            {pluralize(spend.count, "try-on", "try-ons")} · {pluralize(spend.credits, "crédito", "créditos")} de FASHN (US${spend.usd.toFixed(2)})
          </p>
        </div>
        <div className="flex flex-col justify-between gap-2 border border-line p-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Fotos de cuerpo completo</p>
            <p className="mt-1 text-sm">
              {photoCount ? `${photoCount} de 4 (una por ocasión)` : "Aún no subes ninguna: el probador las necesita."}
            </p>
          </div>
          <Link href="/perfil#foto" className="text-sm font-semibold underline">
            {photoCount ? "Administrar mis fotos" : "Subir mis fotos"}
          </Link>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      {state.tryOns.length === 0 ? (
        <EmptyState
          icon={Camera}
          title="Aún no te pruebas nada"
          action={
            <Link href="/cabina" className={buttonClasses({ variant: "accent", className: "mt-2" })}>
              <Sparkles className="size-4" /> Ir a La Cabina
            </Link>
          }
        >
          Pide un outfit en La Cabina y presiona “Probármelo”. También puedes probarte un outfit guardado o lo que tengas
          en la charola.
        </EmptyState>
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 lg:grid-cols-4">
          {state.tryOns.map((record) => {
            const items = record.outfitId ? outfitItems?.get(record.outfitId) : undefined;
            const outdated = items ? !tryOnMatchesOutfit(record, items) : false;
            return (
              <li key={record.id} className="flex flex-col gap-2">
                <a
                  href={record.image.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Ver en grande: ${record.title}${outdated ? " (desactualizada)" : ""}`}
                  className="group relative block aspect-3/4 overflow-hidden bg-surface"
                >
                  <Image
                    src={record.image.thumbUrl}
                    alt=""
                    fill
                    unoptimized
                    sizes="(min-width: 1024px) 22vw, 45vw"
                    className={cn("object-cover", outdated && "opacity-75")}
                  />
                  {outdated && <OutdatedTryOnBadge className="absolute left-2 top-2" />}
                  <span className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-full bg-paper/90 opacity-0 transition-opacity group-hover:opacity-100">
                    <ExternalLink className="size-3.5" />
                  </span>
                </a>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-1 text-sm font-semibold">{record.title}</p>
                    <p className="text-xs text-muted">
                      {record.createdAt ? formatShortDate(localDateKey(record.createdAt)) : "Guardando…"} · {TRY_ON_MODE_INFO[record.mode].label} ·{" "}
                      {pluralize(record.creditsUsed, "crédito", "créditos")}
                    </p>
                    {record.bodyFormality && <p className="text-xs text-muted">Foto {FORMALITY_LABELS[record.bodyFormality]}</p>}
                    {record.outfitId && (
                      <Link href={`/outfits/${record.outfitId}`} className="text-xs font-semibold underline">
                        Ver el outfit
                      </Link>
                    )}
                    {record.product && (
                      <Link href={`/shein?lista=${encodeURIComponent(record.product.listId)}`} className="text-xs font-semibold underline">
                        Ver en tu lista de SHEIN
                      </Link>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmId(record.id)}
                    disabled={busyId === record.id}
                    aria-label={`Eliminar ${record.title}`}
                    className="p-1.5 text-muted hover:text-danger disabled:opacity-40"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
                {byId && record.garmentIds.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {record.garmentIds.map((id) => {
                      const garment = byId.get(id);
                      return garment ? (
                        <Link key={id} href={`/closet/${id}`} aria-label={garment.name} className="relative h-10 w-8 overflow-hidden bg-surface">
                          <Image src={garment.photos[0].thumbUrl} alt="" fill unoptimized sizes="32px" className="object-cover" />
                        </Link>
                      ) : null;
                    })}
                  </div>
                )}
                {confirmId === record.id && (
                  <div role="alertdialog" aria-label="Confirmar" className="flex flex-wrap items-center gap-2 text-xs">
                    <span>¿Eliminar esta imagen?</span>
                    <Button size="sm" className="bg-danger hover:bg-danger/90" onClick={() => void remove(record)}>
                      Eliminar
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmId(null)}>
                      Cancelar
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
