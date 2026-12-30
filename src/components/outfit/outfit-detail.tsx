"use client";

import {
  CalendarCheck,
  Check,
  ExternalLink,
  History,
  Lightbulb,
  Pencil,
  SearchX,
  Share2,
  ShoppingBag,
  Sparkles,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useLayoutEffect, useMemo, useState } from "react";
import { GarmentPhoto } from "@/components/closet/garment-photo";
import { ShareDialog } from "@/components/share/share-dialog";
import { OutdatedTryOnBadge } from "@/components/tryon/outdated-badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { ChoiceChips } from "@/components/ui/choice-chips";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { TextField } from "@/components/ui/field";
import { GradeBadge } from "@/components/ui/grade-badge";
import { DetailSkeleton } from "@/components/ui/skeletons";
import { currentReview, inferFormality } from "@/lib/cabina/analysis";
import { useToday } from "@/lib/client/use-today";
import { describeSaveError } from "@/lib/data/garments";
import { useGarments } from "@/lib/data/garments-context";
import { deleteOutfit, saveOutfitReview, setOutfitWorn, updateOutfit, useSavedOutfit } from "@/lib/data/outfits";
import { deleteTryOn, useTryOns, type TryOnsState } from "@/lib/data/tryons";
import { describeDaysAgo, formatShortDate, localDateKey } from "@/lib/dates";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import { formatApproxMXN, pluralize } from "@/lib/format";
import {
  FORMALITIES,
  FORMALITY_LABELS,
  OCCASION_LABELS,
  OCCASIONS,
  SEASON_LABELS,
  SEASONS,
  type Formality,
  type Occasion,
  type Season,
} from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import {
  hasOutfitBase,
  OUTFIT_SLOT_LABELS,
  outfitGarmentIds,
  outfitPieces,
  outfitSignature,
  outfitTitleSchema,
  pruneOutfit,
  type OutfitItems,
  type SavedOutfit,
} from "@/lib/schemas/outfit";
import { TRY_ON_MODE_INFO, tryOnMatchesOutfit, type TryOnRecord } from "@/lib/schemas/tryon";
import { useOutfitTray } from "@/lib/store/outfit-tray";
import { useTryOn } from "@/lib/store/try-on";
import { OutfitAnalysis } from "./outfit-analysis";
import { OutfitSlotsEditor } from "./outfit-editor";
import { RulesCheck } from "./rules-check";

/** Vista individual de un outfit guardado. El id se lee con useParams, dentro de <Suspense>. */
export function OutfitDetail() {
  const { id } = useParams<{ id: string }>();
  const user = useCurrentUser();
  const state = useSavedOutfit(user.uid, id);
  const garments = useGarments();
  // El outfit que se está eliminando desaparece antes de salir de la página: no mostrar "no encontrado".
  const [deletingId, setDeletingId] = useState<string | null>(null);

  if (state.status === "loading" || garments.status === "idle" || garments.status === "loading") return <DetailSkeleton />;
  if (state.status === "error") return <ErrorState message={state.message} />;
  if (garments.status === "error") return <ErrorState message={garments.message} />;
  const outfit = state.outfit;
  if (!outfit && deletingId === id) return <DetailSkeleton />;
  if (!outfit) {
    return (
      <EmptyState
        icon={SearchX}
        title="No encontramos este outfit"
        action={
          <Link href="/outfits" className={buttonClasses({ variant: "secondary", className: "mt-2" })}>
            Ver mis outfits
          </Link>
        }
      >
        Puede que lo hayas eliminado.
      </EmptyState>
    );
  }
  return <OutfitDetailView key={outfit.id} outfit={outfit} garments={garments.garments} byId={garments.byId} onDeleting={setDeletingId} />;
}

function ErrorState({ message }: { message: string }) {
  return (
    <EmptyState icon={TriangleAlert} title="Algo salió mal">
      {message}
    </EmptyState>
  );
}

type Draft = { title: string; items: OutfitItems; formality: Formality | null; season: Season | null; occasion: Occasion | null };
type Message = { kind: "error" | "success"; text: string };

const NO_BASE = "Le falta la base: una prenda de arriba y una de abajo, o una pieza.";

type ViewProps = {
  outfit: SavedOutfit;
  garments: ReadonlyArray<Garment>;
  byId: ReadonlyMap<string, Garment>;
  onDeleting: (id: string | null) => void;
};

/** Cómo te queda, el comentario de La Cabina, sus prendas, su calificación, edición y fotos del probador. */
function OutfitDetailView({ outfit, garments, byId, onDeleting }: ViewProps) {
  const user = useCurrentUser();
  const router = useRouter();
  const today = useToday();
  const tray = useOutfitTray();
  const tryOn = useTryOn();
  const tryOnsState = useTryOns(user.uid);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [confirmTryOnId, setConfirmTryOnId] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);

  // Al ocultarse la página (navegación con <Activity>), no conservar avisos, confirmaciones ni ventanas abiertas.
  useLayoutEffect(
    () => () => {
      setMessage(null);
      setConfirmingDelete(false);
      setConfirmTryOnId(null);
      setSharing(false);
    },
    [],
  );

  const existing = useMemo(() => new Set(byId.keys()), [byId]);
  const records = useMemo(
    () => (tryOnsState.status === "ready" ? tryOnsState.tryOns.filter((record) => record.outfitId === outfit.id) : []),
    [tryOnsState, outfit.id],
  );
  // La portada es la foto más reciente que corresponde a las prendas actuales (si se editó, las viejas no).
  const cover = records.find((record) => tryOnMatchesOutfit(record, outfit.items)) ?? null;
  const ids = outfitGarmentIds(outfit.items);
  const missing = ids.filter((id) => !byId.has(id)).length;
  const wornToday = today !== "" && outfit.wornDates.includes(today);
  const lastWorn = outfit.wornDates.at(-1);
  const created = outfit.createdAt ? localDateKey(outfit.createdAt) : null;
  const edited = outfit.itemsEditedAt ? localDateKey(outfit.itemsEditedAt) : null;
  const meta = [
    outfit.formality && FORMALITY_LABELS[outfit.formality],
    outfit.season && SEASON_LABELS[outfit.season],
    outfit.occasion && OCCASION_LABELS[outfit.occasion],
  ]
    .filter(Boolean)
    .join(" · ");
  const hasComment = Boolean(outfit.explanation || outfit.tips.length);
  // La calificación del estilista, si su análisis corresponde a las prendas y la ocasión actuales.
  const analysis = currentReview(outfit, byId);

  const draftItems = draft ? pruneOutfit(draft.items, (id) => byId.has(id)) : null;
  const draftHasBase = draftItems ? hasOutfitBase(draftItems) : true;
  const itemsChanged = draftItems ? outfitSignature(draftItems) !== outfitSignature(outfit.items) : false;

  async function run(action: () => Promise<void>, success?: string) {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      if (success) setMessage({ kind: "success", text: success });
    } catch (error) {
      setMessage({ kind: "error", text: describeSaveError(error) });
    } finally {
      setBusy(false);
    }
  }

  function startEditing() {
    setDraft({ title: outfit.title, items: outfit.items, formality: outfit.formality, season: outfit.season, occasion: outfit.occasion });
    setMessage(null);
    setConfirmingDelete(false);
  }

  async function saveDraft() {
    if (!draft || !draftItems) return;
    if (!draftHasBase) {
      setMessage({ kind: "error", text: NO_BASE });
      return;
    }
    const title = outfitTitleSchema.safeParse(draft.title);
    if (!title.success) {
      setMessage({ kind: "error", text: title.error.issues[0]?.message ?? "Revisa el nombre." });
      return;
    }
    await run(async () => {
      await updateOutfit(
        user.uid,
        outfit.id,
        { title: title.data || outfit.title, items: draftItems, formality: draft.formality, season: draft.season, occasion: draft.occasion },
        { itemsChanged },
      );
      setDraft(null);
    }, "Cambios guardados.");
  }

  async function remove() {
    setBusy(true);
    onDeleting(outfit.id);
    try {
      await deleteOutfit(user.uid, outfit.id);
      router.replace("/outfits");
    } catch (error) {
      onDeleting(null);
      setMessage({ kind: "error", text: describeSaveError(error) });
      setBusy(false);
    }
  }

  function openTryOn() {
    tryOn.open({
      outfitId: outfit.id,
      items: outfit.items,
      // Los armados a mano sin formalidad usan la foto de cuerpo completo que va con sus prendas.
      formality: outfit.formality ?? inferFormality(outfit.items, byId),
      title: outfit.title,
      source: "outfit",
    });
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-5">
        <nav aria-label="Ruta" className="truncate text-sm text-muted">
          <Link href="/outfits" className="hover:text-ink hover:underline">
            Outfits
          </Link>
          <span aria-hidden> / </span>
          <span className="text-ink">{outfit.title}</span>
        </nav>

        <div className="grid gap-6 md:grid-cols-2 md:gap-10">
          <div className="flex min-w-0 flex-col gap-3 self-start md:sticky md:top-36">
            <OutfitHero outfit={outfit} byId={byId} cover={cover} hasOlder={records.length > 0 && !cover} />
          </div>

          {draft ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void saveDraft();
              }}
              className="flex min-w-0 flex-col gap-6"
            >
              <h1 className="font-display text-xl font-extrabold uppercase tracking-wide">Editar outfit</h1>
              <fieldset disabled={busy} className="contents">
                <TextField
                  label="Nombre"
                  value={draft.title}
                  onChange={(title) => setDraft({ ...draft, title })}
                  maxLength={60}
                  placeholder={outfit.title}
                />
                <ChoiceChips
                  legend="Formalidad"
                  optional
                  options={FORMALITIES.map((value) => ({ value, label: FORMALITY_LABELS[value] }))}
                  value={draft.formality ?? undefined}
                  onChange={(formality) => setDraft({ ...draft, formality: formality ?? null })}
                  allowClear
                  hint="Para revisarlo con las reglas y elegir tu foto de cuerpo completo al probártelo."
                />
                <ChoiceChips
                  legend="Temporada"
                  optional
                  options={SEASONS.map((value) => ({ value, label: SEASON_LABELS[value] }))}
                  value={draft.season ?? undefined}
                  onChange={(season) => setDraft({ ...draft, season: season ?? null })}
                  allowClear
                  hint="Sin temporada, sirve todo el año."
                />
                <ChoiceChips
                  legend="Ocasión"
                  optional
                  options={OCCASIONS.map((value) => ({ value, label: OCCASION_LABELS[value] }))}
                  value={draft.occasion ?? undefined}
                  onChange={(occasion) => setDraft({ ...draft, occasion: occasion ?? null })}
                  allowClear
                  hint="Cuenta para la calificación: qué prendas van con la ocasión y cuáles no lucen."
                />
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-semibold">Prendas</p>
                  <OutfitSlotsEditor
                    items={draft.items}
                    onChange={(items) => {
                      setDraft({ ...draft, items });
                      setMessage(null);
                    }}
                    garments={garments}
                    byId={byId}
                    formality={draft.formality ?? inferFormality(draft.items, byId)}
                  />
                  {!draftHasBase && <p className="text-sm text-danger">{NO_BASE}</p>}
                </div>
              </fieldset>

              <RulesCheck items={draft.items} byId={byId} today={today} formality={draft.formality} season={draft.season} occasion={draft.occasion} />

              {itemsChanged && records.length > 0 && (
                <p className="text-xs text-muted">Tus fotos del probador no se borran, pero quedarán marcadas como desactualizadas.</p>
              )}
              <StatusMessage message={message} />
              <div className="flex flex-wrap-reverse items-center justify-between gap-3 border-t border-line pt-4">
                <Button
                  variant="ghost"
                  disabled={busy}
                  className="max-sm:w-full"
                  onClick={() => {
                    setDraft(null);
                    setMessage(null);
                  }}
                >
                  Cancelar
                </Button>
                <Button type="submit" size="lg" disabled={busy || !draftHasBase} className="max-sm:w-full">
                  {busy ? "Guardando…" : "Guardar cambios"}
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex min-w-0 flex-col gap-5">
              <div>
                <p className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide">
                  <span className={cn("px-1.5 py-0.5 text-paper", outfit.source === "cabina" ? "bg-accent" : "bg-ink")}>
                    {outfit.source === "cabina" ? "La Cabina" : "Armado por ti"}
                  </span>
                  {meta && <span className="text-muted">{meta}</span>}
                </p>
                <h1 className="mt-2 font-display text-xl font-extrabold uppercase tracking-wide sm:text-2xl md:text-3xl">{outfit.title}</h1>
                {analysis && (
                  <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <GradeBadge grade={analysis.grade} ok={analysis.rulesOk} size="lg" title="Calificación del estilista" />
                    <span className="text-muted">/10 · {analysis.verdict}</span>
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 border-y border-line py-3 text-sm">
                <span>
                  <strong className="text-base">{outfit.wornDates.length}</strong> {outfit.wornDates.length === 1 ? "vez usado" : "veces usado"}
                </span>
                <span className="text-muted">Última vez: {lastWorn && today ? describeDaysAgo(lastWorn, today) : "nunca"}</span>
                {created && <span className="text-muted">Guardado el {formatShortDate(created)}</span>}
                {edited && <span className="text-muted">Editado el {formatShortDate(edited)}</span>}
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant={wornToday ? "secondary" : "primary"}
                  aria-pressed={wornToday}
                  disabled={busy || today === ""}
                  onClick={() => void run(() => setOutfitWorn(user.uid, outfit, today, !wornToday, existing))}
                >
                  {wornToday ? <Check className="size-3.5" /> : <CalendarCheck className="size-3.5" />}
                  {wornToday ? "Usado hoy" : "Lo usé hoy"}
                </Button>
                <Button size="sm" variant="accent" onClick={openTryOn} disabled={busy || missing === ids.length}>
                  <Sparkles className="size-3.5" /> {records.length ? "Volver a probar" : "Probármelo"}
                </Button>
                <Button size="sm" variant="secondary" onClick={startEditing} disabled={busy}>
                  <Pencil className="size-3.5" /> Editar
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    tray.replace(outfit.items);
                    tray.setOpen(true);
                  }}
                >
                  <ShoppingBag className="size-3.5" /> A la charola
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setSharing(true)} disabled={busy}>
                  <Share2 className="size-3.5" /> Compartir
                </Button>
              </div>
              {sharing && <ShareDialog kind="outfit" outfit={outfit} byId={byId} tryOn={cover} onClose={() => setSharing(false)} />}
              {wornToday && <p className="-mt-2 text-xs text-muted">¿Te equivocaste? Vuelve a tocar “Usado hoy” para desmarcarlo.</p>}
              <StatusMessage message={message} />

              {hasComment && (
                <section aria-labelledby="comentario-cabina" className="flex flex-col gap-3 border-l-2 border-accent bg-surface p-4">
                  <h2 id="comentario-cabina" className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">
                    Lo que dijo La Cabina
                  </h2>
                  {outfit.explanation && <p className="text-sm leading-relaxed text-ink/85">{outfit.explanation}</p>}
                  {outfit.tips.length > 0 && (
                    <ul className="flex flex-col gap-2 text-sm">
                      {outfit.tips.map((tip) => (
                        <li key={tip} className="flex gap-2">
                          <Lightbulb aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" />
                          {tip}
                        </li>
                      ))}
                    </ul>
                  )}
                  {outfit.itemsEditedAt && (
                    <p className="text-xs text-muted">Cambiaste prendas después: el comentario es del outfit que armó La Cabina.</p>
                  )}
                </section>
              )}

              <section aria-labelledby="prendas-outfit" className="flex flex-col gap-2">
                <h2 id="prendas-outfit" className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">
                  Prendas ({ids.length})
                </h2>
                <ul className="divide-y divide-line border-y border-line">
                  {outfitPieces(outfit.items).map(({ slot, id }) => {
                    const garment = byId.get(id);
                    const photo = garment?.photos[0];
                    return (
                      <li key={id} className="flex items-center gap-3 py-2.5">
                        <div className="relative h-16 w-12 shrink-0 overflow-hidden bg-surface">
                          {photo && <GarmentPhoto src={photo.thumbUrl} alt="" width={photo.width} height={photo.height} sizes="48px" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{OUTFIT_SLOT_LABELS[slot]}</p>
                          {garment ? (
                            <Link href={`/closet/${garment.id}`} className="line-clamp-2 text-sm hover:underline">
                              {garment.name}
                            </Link>
                          ) : (
                            <p className="text-sm text-muted">Prenda eliminada</p>
                          )}
                          {garment?.archived && <p className="text-[11px] text-muted">Archivada</p>}
                        </div>
                        {garment && (
                          <span className="shrink-0 text-[11px] uppercase tracking-wide text-muted">{FORMALITY_LABELS[garment.formality]}</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>

              <OutfitAnalysis
                items={outfit.items}
                formality={outfit.formality}
                season={outfit.season}
                occasion={outfit.occasion}
                review={outfit.analysis}
                onReview={(review) =>
                  void saveOutfitReview(user.uid, outfit.id, review).catch(() =>
                    setMessage({ kind: "error", text: "El análisis salió, pero no se pudo guardar con el outfit. Revisa tu conexión." }),
                  )
                }
              />

              <div className="border-t border-line pt-4">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmingDelete(true)}
                  className="flex items-center gap-1.5 text-sm font-semibold text-danger hover:underline disabled:opacity-40"
                >
                  <Trash2 className="size-4" /> Eliminar outfit
                </button>
                {confirmingDelete && (
                  <div role="alertdialog" aria-label="Confirmar eliminación" className="mt-3 flex flex-col gap-3 border border-danger/50 bg-danger/5 p-4">
                    <p className="text-sm">
                      ¿Eliminar <strong>{outfit.title}</strong>? Las prendas no se borran y sus fotos siguen en el Probador.
                    </p>
                    <div className="flex flex-wrap gap-3">
                      <Button size="sm" className="bg-danger hover:bg-danger/90" disabled={busy} onClick={() => void remove()}>
                        {busy ? "Eliminando…" : "Sí, eliminar"}
                      </Button>
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmingDelete(false)}>
                        Cancelar
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <TryOnPhotos
        state={tryOnsState}
        records={records}
        items={outfit.items}
        coverId={cover?.id ?? null}
        byId={byId}
        busy={busy}
        confirmId={confirmTryOnId}
        onAskDelete={setConfirmTryOnId}
        onDelete={(record) => {
          setConfirmTryOnId(null);
          void run(() => deleteTryOn(user.uid, record), "Foto eliminada.");
        }}
      />
    </div>
  );
}

/** La foto más reciente del probador o, si no hay una de la versión actual, las prendas. */
function OutfitHero({
  outfit,
  byId,
  cover,
  hasOlder,
}: {
  outfit: SavedOutfit;
  byId: ReadonlyMap<string, Garment>;
  cover: TryOnRecord | null;
  hasOlder: boolean;
}) {
  if (cover) {
    return (
      <figure className="flex flex-col gap-2">
        <a
          href={cover.image.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Ver en grande cómo te queda: ${outfit.title}`}
          className="relative block aspect-3/4 overflow-hidden bg-surface"
        >
          <Image src={cover.image.url} alt="" fill unoptimized loading="eager" sizes="(min-width: 768px) 45vw, 100vw" className="object-cover" />
          <span className="pointer-events-none absolute left-3 top-3 flex items-center gap-1 bg-accent px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-paper">
            <Sparkles className="size-3" /> Así te queda
          </span>
          <span className="pointer-events-none absolute bottom-3 right-3 flex size-8 items-center justify-center rounded-full bg-paper/90">
            <ExternalLink className="size-4" />
          </span>
        </a>
        <figcaption className="text-xs text-muted">
          Generado por FASHN {cover.createdAt ? `el ${formatShortDate(localDateKey(cover.createdAt))}` : "hace un momento"} ·{" "}
          {TRY_ON_MODE_INFO[cover.mode].label}
          {cover.bodyFormality ? ` · con tu foto ${FORMALITY_LABELS[cover.bodyFormality].toLowerCase()}` : ""}
        </figcaption>
      </figure>
    );
  }

  const pieces = outfitPieces(outfit.items);
  return (
    <div className="flex flex-col gap-2">
      <div className={cn("grid gap-1 bg-surface p-1", pieces.length > 4 ? "grid-cols-3" : pieces.length > 1 ? "grid-cols-2" : "grid-cols-1")}>
        {pieces.map(({ id }) => {
          const garment = byId.get(id);
          const photo = garment?.photos[0];
          return (
            <div key={id} className="relative aspect-3/4 overflow-hidden bg-paper">
              {garment && photo ? (
                <Link href={`/closet/${garment.id}`} aria-label={garment.name} className="absolute inset-0">
                  <GarmentPhoto src={photo.thumbUrl} alt="" width={photo.width} height={photo.height} sizes="(min-width: 768px) 22vw, 48vw" />
                </Link>
              ) : (
                <span className="absolute inset-0 flex items-center justify-center p-2 text-center text-xs text-muted">Prenda eliminada</span>
              )}
            </div>
          );
        })}
      </div>
      {hasOlder && (
        <p className="flex items-start gap-1.5 text-xs text-muted">
          <History className="mt-px size-3.5 shrink-0" aria-hidden />
          <span>
            Tus fotos del probador de este outfit están desactualizadas: son de antes de que cambiaras sus prendas. Siguen abajo; pruébatelo de
            nuevo para verlo como quedó.
          </span>
        </p>
      )}
    </div>
  );
}

/** Todas las imágenes que generó FASHN para este outfit, con su costo. */
function TryOnPhotos({
  state,
  records,
  items,
  coverId,
  byId,
  busy,
  confirmId,
  onAskDelete,
  onDelete,
}: {
  state: TryOnsState;
  records: ReadonlyArray<TryOnRecord>;
  items: OutfitItems;
  coverId: string | null;
  byId: ReadonlyMap<string, Garment>;
  busy: boolean;
  confirmId: string | null;
  onAskDelete: (id: string | null) => void;
  onDelete: (record: TryOnRecord) => void;
}) {
  const credits = records.reduce((sum, record) => sum + record.creditsUsed, 0);
  const usd = records.reduce((sum, record) => sum + record.costUSD, 0);

  return (
    <section aria-labelledby="fotos-probador" className="flex flex-col gap-4 border-t border-line pt-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="fotos-probador" className="font-display text-lg font-extrabold uppercase tracking-wide">
            Fotos del probador
            {records.length > 0 && <span className="ml-2 align-middle text-sm font-semibold text-muted">({records.length})</span>}
          </h2>
          <p className="text-sm text-muted">Lo que generó FASHN con tu foto de cuerpo completo.</p>
        </div>
        {records.length > 0 && (
          <p className="text-sm text-muted">
            En total: {pluralize(credits, "crédito", "créditos")} ({formatApproxMXN(usd)})
          </p>
        )}
      </div>

      {state.status === "loading" ? (
        <div aria-busy="true" aria-label="Cargando" className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          <div className="skeleton aspect-3/4" />
          <div className="skeleton aspect-3/4" />
        </div>
      ) : state.status === "error" ? (
        <p role="alert" className="text-sm text-danger">
          {state.message}
        </p>
      ) : records.length === 0 ? (
        <p className="border border-dashed border-line p-4 text-sm text-muted">
          Aún no te lo pruebas. “Probármelo” te lo pone con tu foto y te dice el costo antes de generar.
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
          {records.map((record) => {
            const current = tryOnMatchesOutfit(record, items);
            return (
              <li key={record.id} className="flex flex-col gap-2">
                <a
                  href={record.image.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Ver en grande la foto del ${record.createdAt ? formatShortDate(localDateKey(record.createdAt)) : "probador"}`}
                  className="group relative block aspect-3/4 overflow-hidden bg-surface"
                >
                  <Image
                    src={record.image.thumbUrl}
                    alt=""
                    fill
                    unoptimized
                    sizes="(min-width: 1024px) 22vw, (min-width: 640px) 30vw, 45vw"
                    className={cn("object-cover", !current && "opacity-75")}
                  />
                  {record.id === coverId && (
                    <span className="pointer-events-none absolute left-2 top-2 bg-accent px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-paper">
                      Portada
                    </span>
                  )}
                  {!current && <OutdatedTryOnBadge className="absolute left-2 top-2" />}
                  <span className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-full bg-paper/90 opacity-0 transition-opacity group-hover:opacity-100">
                    <ExternalLink className="size-3.5" />
                  </span>
                </a>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1 text-xs text-muted">
                    <p className="font-semibold text-ink">{record.createdAt ? formatShortDate(localDateKey(record.createdAt)) : "Guardando…"}</p>
                    <p>
                      {TRY_ON_MODE_INFO[record.mode].label} · {pluralize(record.creditsUsed, "crédito", "créditos")} ({formatApproxMXN(record.costUSD)})
                    </p>
                    {record.bodyFormality && <p>Foto {FORMALITY_LABELS[record.bodyFormality].toLowerCase()}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => onAskDelete(record.id)}
                    disabled={busy}
                    aria-label="Eliminar esta foto"
                    className="p-1.5 text-muted hover:text-danger disabled:opacity-40"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
                {!current && record.garmentIds.length > 0 && (
                  <div className="flex flex-wrap gap-1" aria-label="Prendas que se probaron">
                    {record.garmentIds.map((id) => {
                      const photo = byId.get(id)?.photos[0];
                      return photo ? (
                        <span key={id} className="relative h-10 w-8 overflow-hidden bg-surface">
                          <Image src={photo.thumbUrl} alt="" fill unoptimized sizes="32px" className="object-cover" />
                        </span>
                      ) : null;
                    })}
                  </div>
                )}
                {confirmId === record.id && (
                  <div role="alertdialog" aria-label="Confirmar" className="flex flex-wrap items-center gap-2 text-xs">
                    <span>¿Eliminar esta foto?</span>
                    <Button size="sm" className="bg-danger hover:bg-danger/90" disabled={busy} onClick={() => onDelete(record)}>
                      Eliminar
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => onAskDelete(null)}>
                      Cancelar
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function StatusMessage({ message }: { message: Message | null }) {
  if (!message) return null;
  return (
    <p role={message.kind === "error" ? "alert" : "status"} className={cn("text-sm", message.kind === "error" ? "text-danger" : "text-success")}>
      {message.text}
    </p>
  );
}
