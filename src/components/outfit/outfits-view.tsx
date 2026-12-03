"use client";

import { CalendarCheck, Check, Layers, ShoppingBag, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useLayoutEffect, useMemo, useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { GradeBadge } from "@/components/ui/grade-badge";
import { OutdatedTryOnBadge } from "@/components/tryon/outdated-badge";
import { PageSkeleton } from "@/components/ui/skeletons";
import { currentReview, inferFormality } from "@/lib/cabina/analysis";
import { useToday } from "@/lib/client/use-today";
import { useGarments } from "@/lib/data/garments-context";
import { deleteOutfit, setOutfitWorn, useSavedOutfits } from "@/lib/data/outfits";
import { useTryOns } from "@/lib/data/tryons";
import { describeDaysAgo, formatShortDate, localDateKey } from "@/lib/dates";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import { pluralize } from "@/lib/format";
import { FORMALITY_LABELS, OCCASION_LABELS, SEASON_LABELS } from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import { outfitGarmentIds, type SavedOutfit } from "@/lib/schemas/outfit";
import { groupTryOnsByOutfit, tryOnMatchesOutfit, type TryOnRecord } from "@/lib/schemas/tryon";
import { useOutfitTray } from "@/lib/store/outfit-tray";
import { useTryOn } from "@/lib/store/try-on";
import { OutfitMosaic } from "./outfit-thumbs";

const NO_TRY_ONS: TryOnRecord[] = [];

/** Lookbook: outfits guardados, cuándo se usaron y atajos para volver a usarlos. */
export function OutfitsView() {
  const user = useCurrentUser();
  const outfits = useSavedOutfits(user.uid);
  const garments = useGarments();
  const tray = useOutfitTray();
  const tryOn = useTryOn();
  const tryOns = useTryOns(user.uid);
  const today = useToday();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(
    () => () => {
      setConfirmId(null);
      setError(null);
    },
    [],
  );

  const byId = useMemo(() => (garments.status === "ready" ? garments.byId : new Map<string, Garment>()), [garments]);
  const existing = useMemo(() => new Set(byId.keys()), [byId]);
  const tryOnsByOutfit = useMemo(
    () => (tryOns.status === "ready" ? groupTryOnsByOutfit(tryOns.tryOns) : new Map<string, TryOnRecord[]>()),
    [tryOns],
  );

  if (outfits.status === "loading" || garments.status === "loading" || garments.status === "idle") return <PageSkeleton />;
  if (outfits.status === "error") {
    return (
      <EmptyState icon={TriangleAlert} title="Algo salió mal">
        {outfits.message}
      </EmptyState>
    );
  }

  async function run(id: string, action: () => Promise<void>) {
    setBusyId(id);
    setError(null);
    try {
      await action();
    } catch {
      setError("No se pudo completar. Revisa tu conexión e intenta de nuevo.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-wide md:text-3xl">
          Outfits
          {outfits.outfits.length > 0 && <span className="ml-2 align-middle text-sm font-semibold text-muted">({outfits.outfits.length})</span>}
        </h1>
        <p className="mt-1 text-sm text-muted">Tus combinaciones guardadas, de La Cabina o armadas con la charola.</p>
      </div>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      {outfits.outfits.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="Aún no tienes outfits"
          action={
            <Link href="/closet" className={buttonClasses({ className: "mt-2" })}>
              Ir a mi clóset
            </Link>
          }
        >
          Pide uno en La Cabina según la ocasión, o junta prendas en la charola con el botón + de cada tarjeta y
          guárdalas como outfit.
        </EmptyState>
      ) : (
        // En el celular, 2 columnas como el clóset; si solo hay un outfit, ocupa todo el ancho.
        <ul
          className={cn(
            "grid gap-x-3 gap-y-7 sm:grid-cols-2 sm:gap-x-5 sm:gap-y-8 lg:grid-cols-3",
            outfits.outfits.length === 1 ? "grid-cols-1" : "grid-cols-2",
          )}
        >
          {outfits.outfits.map((outfit) => (
            <li key={outfit.id}>
              <OutfitCard
                compact={outfits.outfits.length > 1}
                outfit={outfit}
                byId={byId}
                today={today}
                busy={busyId === outfit.id}
                confirming={confirmId === outfit.id}
                onToggleWorn={(worn) => void run(outfit.id, () => setOutfitWorn(user.uid, outfit, today, worn, existing))}
                tryOns={tryOnsByOutfit.get(outfit.id) ?? NO_TRY_ONS}
                onTryOn={() =>
                  tryOn.open({
                    outfitId: outfit.id,
                    items: outfit.items,
                    // Los armados a mano sin formalidad usan la foto de cuerpo completo que va con sus prendas.
                    formality: outfit.formality ?? inferFormality(outfit.items, byId),
                    title: outfit.title,
                    source: "outfit",
                  })
                }
                onLoadTray={() => {
                  tray.replace(outfit.items);
                  tray.setOpen(true);
                }}
                onAskDelete={() => setConfirmId(outfit.id)}
                onCancelDelete={() => setConfirmId(null)}
                onDelete={() => void run(outfit.id, () => deleteOutfit(user.uid, outfit.id))}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type CardProps = {
  /** En el celular va en media columna: sin la explicación y con botones de solo ícono. */
  compact: boolean;
  outfit: SavedOutfit;
  byId: ReadonlyMap<string, Garment>;
  today: string;
  busy: boolean;
  confirming: boolean;
  onToggleWorn: (worn: boolean) => void;
  /** Imágenes del probador de este outfit, de la más nueva a la más vieja. */
  tryOns: ReadonlyArray<TryOnRecord>;
  onTryOn: () => void;
  onLoadTray: () => void;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
};

function OutfitCard({
  compact,
  outfit,
  byId,
  today,
  busy,
  confirming,
  onToggleWorn,
  tryOns,
  onTryOn,
  onLoadTray,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: CardProps) {
  const href = `/outfits/${outfit.id}`;
  const ids = outfitGarmentIds(outfit.items);
  const pieces = ids.map((id) => byId.get(id) ?? null);
  const missing = pieces.filter((piece) => piece == null).length;
  const wornToday = today !== "" && outfit.wornDates.includes(today);
  const lastWorn = outfit.wornDates.at(-1);
  const created = outfit.createdAt ? localDateKey(outfit.createdAt) : null;
  // Portada: la foto más reciente que corresponde a las prendas actuales (si se editó, las viejas no cuentan).
  const cover = tryOns.find((record) => tryOnMatchesOutfit(record, outfit.items)) ?? null;
  // En media columna (celular), los botones muestran solo su ícono; el texto queda para lectores de pantalla.
  const label = compact ? "max-sm:sr-only" : undefined;
  const iconButton = compact ? "max-sm:w-9 max-sm:px-0" : undefined;
  // Calificación del estilista, si su análisis sigue correspondiendo a las prendas y la ocasión actuales.
  const analysis = currentReview(outfit, byId);
  const meta = [
    outfit.formality && FORMALITY_LABELS[outfit.formality],
    outfit.season && SEASON_LABELS[outfit.season],
    outfit.occasion && OCCASION_LABELS[outfit.occasion],
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <article className="flex flex-col gap-3">
      {cover ? (
        <div className="flex flex-col gap-1.5">
          <Link href={href} aria-label={`Ver ${outfit.title}`} className="relative block aspect-3/4 overflow-hidden bg-surface">
            <Image src={cover.image.url} alt="" fill unoptimized sizes="(min-width: 1024px) 30vw, (min-width: 640px) 45vw, 90vw" className="object-cover" />
            <span className="pointer-events-none absolute left-2 top-2 flex items-center gap-1 bg-accent px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-paper">
              <Sparkles className="size-3" /> Así te queda
            </span>
            {tryOns.length > 1 && (
              <span className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-ink/70 px-2 py-0.5 text-[11px] font-semibold text-paper">
                {pluralize(tryOns.length, "foto", "fotos")}
              </span>
            )}
          </Link>
          <div className="flex flex-wrap gap-1">
            {pieces.map((piece, index) =>
              piece ? (
                <Link key={ids[index]} href={`/closet/${piece.id}`} aria-label={piece.name} className="relative h-12 w-9 overflow-hidden bg-surface">
                  <Image src={piece.photos[0].thumbUrl} alt="" fill unoptimized sizes="36px" className="object-cover" />
                </Link>
              ) : null,
            )}
          </div>
        </div>
      ) : (
        <Link href={href} aria-label={`Ver ${outfit.title}`} className="relative block">
          <OutfitMosaic ids={ids} byId={byId} sizes="(min-width: 1024px) 15vw, 45vw" />
          {/* Tiene fotos del probador, pero de antes de cambiarle prendas: no se borran, se ven en el outfit. */}
          {tryOns.length > 0 && <OutdatedTryOnBadge label="Foto desactualizada" className="absolute left-2 top-2" />}
        </Link>
      )}

      <div>
        <p className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide">
          <span className={cn("px-1.5 py-0.5 text-paper", outfit.source === "cabina" ? "bg-accent" : "bg-ink")}>
            {outfit.source === "cabina" ? "La Cabina" : "Armado por ti"}
          </span>
          {meta && <span className="text-muted">{meta}</span>}
        </p>
        <h2 className={cn("flex items-start justify-between gap-2 font-semibold", compact && "max-sm:text-sm max-sm:leading-snug")}>
          <Link href={href} className="min-w-0 hover:underline">
            {outfit.title}
          </Link>
          {analysis && <GradeBadge grade={analysis.grade} ok={analysis.rulesOk} title={`Calificación del estilista: ${analysis.verdict}`} />}
        </h2>
        {outfit.explanation && (
          <p className={cn("mt-1 line-clamp-3 text-sm text-ink/75", compact && "max-sm:hidden")}>{outfit.explanation}</p>
        )}
        <p className="mt-1 text-xs text-muted">
          {pluralize(ids.length, "prenda", "prendas")}
          {missing > 0 && ` (${missing} eliminada${missing === 1 ? "" : "s"})`}
          {created && ` · guardado el ${formatShortDate(created)}`}
        </p>
        <p className="text-xs text-muted">
          {outfit.wornDates.length === 0
            ? "Aún no lo usas"
            : `Usado ${pluralize(outfit.wornDates.length, "vez", "veces")}${lastWorn && today ? `, la última ${describeDaysAgo(lastWorn, today)}` : ""}`}
        </p>
      </div>

      <div className={cn("flex flex-wrap items-center", compact ? "gap-1.5 sm:gap-2" : "gap-2")}>
        <Button
          size="sm"
          variant={wornToday ? "secondary" : "primary"}
          aria-pressed={wornToday}
          disabled={busy || today === ""}
          onClick={() => onToggleWorn(!wornToday)}
          className={iconButton}
        >
          {wornToday ? <Check className="size-3.5" /> : <CalendarCheck className="size-3.5" />}
          <span className={label}>{wornToday ? "Usado hoy" : "Lo usé hoy"}</span>
        </Button>
        <Button size="sm" variant="accent" onClick={onTryOn} disabled={busy || missing === ids.length} className={iconButton}>
          <Sparkles className="size-3.5" /> <span className={label}>{tryOns.length ? "Volver a probar" : "Probármelo"}</span>
        </Button>
        <Button size="sm" variant="secondary" onClick={onLoadTray} disabled={busy} className={iconButton}>
          <ShoppingBag className="size-3.5" /> <span className={label}>A la charola</span>
        </Button>
        <button
          type="button"
          onClick={onAskDelete}
          disabled={busy}
          aria-label={`Eliminar ${outfit.title}`}
          className={cn("ml-auto text-muted hover:text-danger disabled:opacity-40", compact ? "p-1.5 sm:p-2" : "p-2")}
        >
          <Trash2 className="size-4" />
        </button>
      </div>

      {confirming && (
        <div role="alertdialog" aria-label="Confirmar eliminación" className="flex flex-wrap items-center gap-3 border border-danger/50 bg-danger/5 p-3 text-sm">
          <span className="flex-1">¿Eliminar este outfit? Las prendas no se borran.</span>
          <Button size="sm" className="bg-danger hover:bg-danger/90" onClick={onDelete} disabled={busy}>
            Eliminar
          </Button>
          <Button size="sm" variant="ghost" onClick={onCancelDelete} disabled={busy}>
            Cancelar
          </Button>
        </div>
      )}
    </article>
  );
}
