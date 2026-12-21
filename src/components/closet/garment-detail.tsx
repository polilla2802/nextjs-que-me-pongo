"use client";

import {
  Archive,
  ArchiveRestore,
  CalendarCheck,
  Check,
  Heart,
  Pencil,
  Plus,
  SearchX,
  Share2,
  Sparkles,
  Trash2,
  TriangleAlert,
  WashingMachine,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useLayoutEffect, useState, type ReactNode } from "react";
import { ShareDialog } from "@/components/share/share-dialog";
import { Button, buttonClasses } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { GradeBadge } from "@/components/ui/grade-badge";
import { DetailSkeleton } from "@/components/ui/skeletons";
import { currentGarmentReview } from "@/lib/cabina/analysis";
import { ImagePrepError, prepareGarmentImage } from "@/lib/client/image";
import { useToday } from "@/lib/client/use-today";
import { costPerUse, isNewGarment, lastWornDate, timesWorn, wornOn } from "@/lib/closet/stats";
import {
  addGarmentPhotos,
  deleteGarment,
  describeSaveError,
  removeGarmentPhoto,
  saveGarmentPhotos,
  saveGarmentReview,
  setGarmentArchived,
  setGarmentFavorite,
  setGarmentLaundry,
  setGarmentWorn,
  updateGarmentFields,
  type NewPhoto,
} from "@/lib/data/garments";
import { useGarments } from "@/lib/data/garments-context";
import { describeDaysAgo, formatShortDate } from "@/lib/dates";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import { formatMXN, pluralize } from "@/lib/format";
import { formatCondition } from "@/lib/schemas/condition";
import {
  COLOR_FAMILY_INFO,
  FORMALITY_LABELS,
  GARMENT_CATEGORY_LABELS,
  GARMENT_CONDITION_INFO,
  GARMENT_TYPE_NAMES,
  OCCASION_LABELS,
  SEASON_LABELS,
  STYLE_LABELS,
} from "@/lib/schemas/enums";
import {
  formValuesFromGarment,
  GARMENT_FIT_LABELS,
  garmentFormSchema,
  guessNextView,
  MAX_GARMENT_PHOTOS,
  PATTERN_LABELS,
  PHOTO_VIEW_LABELS,
  PRINT_PLACEMENT_LABELS,
  RETIRE_DESTINATION_INFO,
  type Garment,
  type GarmentFormValues,
  type PhotoView,
} from "@/lib/schemas/garment";
import { useOutfitTray } from "@/lib/store/outfit-tray";
import { GarmentAnalysis } from "./garment-analysis";
import { GarmentForm, toFieldErrors, type GarmentFormErrors } from "./garment-form";
import { GarmentOutfits } from "./garment-outfits";
import { AddPhotoTile, PhotoGallery, PhotoTools } from "./photo-gallery";

/** Detalle de una prenda: foto, uso, ficha, acciones y edición. */
export function GarmentDetail() {
  const { id } = useParams<{ id: string }>();
  const state = useGarments();
  // La prenda que se está eliminando desaparece antes de salir de la página: no mostrar "no encontrada".
  const [deletingId, setDeletingId] = useState<string | null>(null);

  if (state.status === "idle" || state.status === "loading") return <DetailSkeleton />;
  if (state.status === "error") {
    return (
      <EmptyState icon={TriangleAlert} title="Algo salió mal">
        {state.message}
      </EmptyState>
    );
  }
  const garment = state.byId.get(id);
  if (!garment && deletingId === id) return <DetailSkeleton />;
  if (!garment) {
    return (
      <EmptyState
        icon={SearchX}
        title="No encontramos esta prenda"
        action={
          <Link href="/closet" className={buttonClasses({ variant: "secondary", className: "mt-2" })}>
            Volver al clóset
          </Link>
        }
      >
        Puede que la hayas eliminado.
      </EmptyState>
    );
  }
  return <GarmentDetailView key={garment.id} garment={garment} byId={state.byId} onDeleting={setDeletingId} />;
}

type Message = { kind: "error" | "success"; text: string };

type DetailProps = { garment: Garment; byId: ReadonlyMap<string, Garment>; onDeleting: (id: string | null) => void };

function GarmentDetailView({ garment, byId, onDeleting }: DetailProps) {
  const user = useCurrentUser();
  const router = useRouter();
  const today = useToday();
  const tray = useOutfitTray();
  const [editing, setEditing] = useState<GarmentFormValues | null>(null);
  const [errors, setErrors] = useState<GarmentFormErrors>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [photoBusy, setPhotoBusy] = useState<string | null>(null);
  const [photoMessage, setPhotoMessage] = useState<Message | null>(null);
  const [confirmRemovePhoto, setConfirmRemovePhoto] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);

  // Al ocultarse la página (navegación con <Activity>), no conservar avisos, confirmaciones ni ventanas abiertas.
  useLayoutEffect(
    () => () => {
      setMessage(null);
      setConfirmingDelete(false);
      setPhotoMessage(null);
      setConfirmRemovePhoto(null);
      setSharing(false);
    },
    [],
  );

  const uses = timesWorn(garment);
  const lastWorn = lastWornDate(garment);
  const cost = costPerUse(garment);
  const wornToday = today !== "" && wornOn(garment, today);
  const inTray = tray.has(garment.id);
  const shownIndex = Math.min(photoIndex, garment.photos.length - 1);
  const shownPhoto = garment.photos[shownIndex];
  // La calificación del estilista, si su análisis corresponde a la prenda como está ahora.
  const review = currentGarmentReview(garment);

  async function runPhoto(status: string, action: () => Promise<void>, success?: string) {
    setPhotoBusy(status);
    setPhotoMessage(null);
    try {
      await action();
      if (success) setPhotoMessage({ kind: "success", text: success });
    } catch (error) {
      setPhotoMessage({ kind: "error", text: error instanceof ImagePrepError ? error.message : describeSaveError(error) });
    } finally {
      setPhotoBusy(null);
    }
  }

  /** Agrega fotos a la galería (solo para verla; la IA no las revisa). */
  async function uploadPhotos(files: File[]) {
    const images = files.filter((file) => file.type.startsWith("image/") || /\.(heic|heif)$/i.test(file.name));
    const accepted = images.slice(0, Math.max(0, MAX_GARMENT_PHOTOS - garment.photos.length));
    if (!accepted.length) {
      setPhotoMessage({ kind: "error", text: `Una prenda puede tener hasta ${MAX_GARMENT_PHOTOS} fotos.` });
      return;
    }
    await runPhoto(
      `Subiendo ${pluralize(accepted.length, "foto", "fotos")}…`,
      async () => {
        const seen = garment.photos.map((photo) => photo.view);
        const prepared: NewPhoto[] = [];
        for (const file of accepted) {
          const view = guessNextView(seen);
          seen.push(view);
          prepared.push({ image: await prepareGarmentImage(file), view });
        }
        await addGarmentPhotos(user.uid, garment, prepared);
        setPhotoIndex(garment.photos.length);
      },
      images.length > accepted.length
        ? `Se agregaron ${accepted.length}: una prenda puede tener hasta ${MAX_GARMENT_PHOTOS} fotos.`
        : "Listo. Revisa que la vista de cada foto sea correcta.",
    );
  }

  function changeView(photoId: string, view: PhotoView) {
    void runPhoto("Guardando…", () =>
      saveGarmentPhotos(
        user.uid,
        garment.id,
        garment.photos.map((photo) => (photo.id === photoId ? { ...photo, view } : photo)),
      ),
    );
  }

  function makeMain(photoId: string) {
    setPhotoIndex(0);
    void runPhoto(
      "Guardando…",
      () =>
        saveGarmentPhotos(user.uid, garment.id, [
          ...garment.photos.filter((photo) => photo.id === photoId),
          ...garment.photos.filter((photo) => photo.id !== photoId),
        ]),
      "Es la nueva foto principal.",
    );
  }

  function removePhoto(photoId: string) {
    setConfirmRemovePhoto(null);
    setPhotoIndex(Math.max(0, shownIndex - 1));
    void runPhoto("Quitando la foto…", () => removeGarmentPhoto(user.uid, garment, photoId));
  }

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

  async function saveEdit() {
    if (!editing) return;
    const result = garmentFormSchema.safeParse(editing);
    if (!result.success) {
      setErrors(toFieldErrors(result.error.issues));
      setMessage({ kind: "error", text: "Revisa los campos marcados." });
      return;
    }
    await run(async () => {
      await updateGarmentFields(user.uid, garment.id, result.data);
      setEditing(null);
      setErrors({});
    }, "Cambios guardados.");
  }

  async function remove() {
    setBusy(true);
    onDeleting(garment.id);
    try {
      await deleteGarment(user.uid, garment);
      tray.remove(garment.id);
      router.replace("/closet");
    } catch (error) {
      onDeleting(null);
      setMessage({ kind: "error", text: describeSaveError(error) });
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Ruta" className="truncate text-sm text-muted">
        <Link href="/closet" className="hover:text-ink hover:underline">
          Mi clóset
        </Link>
        <span aria-hidden> / </span>
        <Link href={`/closet?categoria=${garment.category}`} className="hover:text-ink hover:underline">
          {GARMENT_CATEGORY_LABELS[garment.category]}
        </Link>
        <span aria-hidden> / </span>
        <span className="text-ink">{garment.name}</span>
      </nav>

      <div className="grid gap-6 md:grid-cols-2 md:gap-10">
        <div className="flex min-w-0 flex-col gap-3 self-start md:sticky md:top-36">
          <PhotoGallery
            photos={garment.photos.map((photo) => ({
              key: photo.id,
              src: photo.url,
              thumbSrc: photo.thumbUrl,
              width: photo.width,
              height: photo.height,
              label: PHOTO_VIEW_LABELS[photo.view],
            }))}
            index={shownIndex}
            onIndexChange={(next) => {
              setPhotoIndex(next);
              setConfirmRemovePhoto(null);
            }}
            alt={garment.name}
            thumbsSide
            eager
            overlay={
              <div className="pointer-events-none absolute left-3 top-3 flex flex-col items-start gap-1">
                {isNewGarment(garment, today) && (
                  <span className="bg-ink px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-paper">Nueva</span>
                )}
                {garment.archived && (
                  <span className="bg-paper px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-muted">
                    {garment.retired ? `Depurada · ${RETIRE_DESTINATION_INFO[garment.retired.destination].done}` : "Archivada"}
                  </span>
                )}
              </div>
            }
            addTile={
              garment.photos.length < MAX_GARMENT_PHOTOS ? (
                <AddPhotoTile onFiles={(files) => void uploadPhotos(files)} disabled={Boolean(photoBusy)} label="Agregar fotos a esta prenda" />
              ) : undefined
            }
          />
          {shownPhoto && (
            <PhotoTools
              view={shownPhoto.view}
              onViewChange={(view) => changeView(shownPhoto.id, view)}
              isMain={shownIndex === 0}
              onMakeMain={() => makeMain(shownPhoto.id)}
              canRemove={garment.photos.length > 1}
              onRemove={() => setConfirmRemovePhoto(shownPhoto.id)}
              disabled={Boolean(photoBusy)}
            />
          )}
          {confirmRemovePhoto && (
            <div role="alertdialog" aria-label="Confirmar" className="flex flex-wrap items-center gap-3 border border-danger/50 bg-danger/5 p-3 text-sm">
              <span className="flex-1">¿Quitar esta foto de la prenda?</span>
              <Button size="sm" className="bg-danger hover:bg-danger/90" onClick={() => removePhoto(confirmRemovePhoto)}>
                Quitar
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmRemovePhoto(null)}>
                Cancelar
              </Button>
            </div>
          )}
          {photoBusy && (
            <p role="status" className="text-sm text-muted">
              {photoBusy}
            </p>
          )}
          <StatusMessage message={photoMessage} />
        </div>

        {editing ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void saveEdit();
            }}
            className="flex min-w-0 flex-col gap-6"
          >
            <h1 className="font-display text-xl font-extrabold uppercase tracking-wide">Editar prenda</h1>
            <fieldset disabled={busy} className="contents">
              <GarmentForm
                values={editing}
                onChange={(patch) => {
                  setEditing({ ...editing, ...patch });
                  setMessage(null);
                }}
                errors={errors}
              />
            </fieldset>
            <StatusMessage message={message} />
            <div className="flex flex-wrap-reverse items-center justify-between gap-3 border-t border-line pt-4">
              <Button
                variant="ghost"
                disabled={busy}
                className="max-sm:w-full"
                onClick={() => {
                  setEditing(null);
                  setErrors({});
                  setMessage(null);
                }}
              >
                Cancelar
              </Button>
              <Button type="submit" size="lg" disabled={busy} className="max-sm:w-full">
                {busy ? "Guardando…" : "Guardar cambios"}
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex min-w-0 flex-col gap-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">
                {GARMENT_TYPE_NAMES[garment.type]} · {FORMALITY_LABELS[garment.formality]}
              </p>
              <h1 className="mt-1 font-display text-xl font-extrabold uppercase tracking-wide sm:text-2xl md:text-3xl">{garment.name}</h1>
              {review && (
                <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <GradeBadge grade={review.grade} size="lg" title="Calificación del estilista" />
                  <span className="text-muted">/10 · {review.verdict}</span>
                </p>
              )}
            </div>

            {garment.priceMXN != null && (
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-display text-3xl font-extrabold text-accent">{formatMXN(garment.priceMXN)}</span>
                <span className="text-xs text-muted">lo que pagaste</span>
                {cost != null && (
                  <span className="bg-accent-soft px-1.5 py-0.5 text-xs font-semibold text-accent">{formatMXN(cost)} por uso</span>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 border-y border-line py-3 text-sm">
              <span>
                <strong className="text-base">{uses}</strong> {uses === 1 ? "vez usada" : "veces usada"}
              </span>
              <span className="text-muted">Última vez: {lastWorn && today ? describeDaysAgo(lastWorn, today) : "nunca"}</span>
              {garment.laundrySince && (
                <span className="inline-flex items-center gap-1.5 self-center font-semibold text-laundry">
                  <WashingMachine aria-hidden className="size-4" />
                  En la lavandería{today ? ` desde ${describeDaysAgo(garment.laundrySince, today)}` : ""}
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-3">
              <Button
                variant={wornToday ? "secondary" : "primary"}
                aria-pressed={wornToday}
                disabled={busy || today === ""}
                onClick={() => void run(() => setGarmentWorn(user.uid, garment.id, today, !wornToday))}
              >
                {wornToday ? <Check className="size-4" /> : <CalendarCheck className="size-4" />}
                {wornToday ? "Usada hoy" : "La usé hoy"}
              </Button>
              {/* A mano: nada la manda ni la saca sola de la lavandería. */}
              <Button
                variant="secondary"
                disabled={busy || today === ""}
                onClick={() => void run(() => setGarmentLaundry(user.uid, garment.id, garment.laundrySince ? null : today))}
              >
                {garment.laundrySince ? <Sparkles className="size-4" /> : <WashingMachine className="size-4" />}
                {garment.laundrySince ? "Ya está limpia" : "A la lavandería"}
              </Button>
              <Button variant="secondary" aria-pressed={inTray} onClick={() => tray.toggle(garment)}>
                {inTray ? <Check className="size-4" /> : <Plus className="size-4" />}
                {inTray ? "En la charola" : "A la charola"}
              </Button>
              <Button
                variant="ghost"
                aria-pressed={garment.favorite}
                aria-label={garment.favorite ? "Quitar de favoritas" : "Marcar como favorita"}
                disabled={busy}
                onClick={() => void run(() => setGarmentFavorite(user.uid, garment.id, !garment.favorite))}
                className="border border-line"
              >
                <Heart className={cn("size-5", garment.favorite && "fill-accent text-accent")} />
              </Button>
              <Button variant="ghost" onClick={() => setSharing(true)} className="border border-line">
                <Share2 className="size-4" /> Compartir
              </Button>
            </div>
            {sharing && <ShareDialog kind="garment" garment={garment} byId={byId} onClose={() => setSharing(false)} />}
            {wornToday && <p className="-mt-2 text-xs text-muted">¿Te equivocaste? Vuelve a tocar “Usada hoy” para desmarcarla.</p>}

            <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-sm">
              <Row label="Colores">
                <span className="flex flex-wrap gap-x-3 gap-y-1">
                  {(garment.colors.length
                    ? garment.colors
                    : garment.colorFamilies.map((family) => ({ name: COLOR_FAMILY_INFO[family].label, hex: COLOR_FAMILY_INFO[family].hex }))
                  ).map((color, index) => (
                    <span key={`${color.hex}-${index}`} className="inline-flex items-center gap-1.5">
                      <span aria-hidden className="size-3.5 rounded-full border border-black/15" style={{ background: color.hex }} />
                      {color.name}
                    </span>
                  ))}
                </span>
              </Row>
              <Row label="Estampado">
                {PATTERN_LABELS[garment.pattern]}
                {garment.printPlacement !== "ninguno" && ` · ${PRINT_PLACEMENT_LABELS[garment.printPlacement].toLowerCase()}`}
              </Row>
              <Row label="Temporada">
                {garment.seasons.length ? garment.seasons.map((season) => SEASON_LABELS[season]).join(" y ") : "Todo el año"}
              </Row>
              <Row label="Estado">
                {garment.condition || garment.conditionScore != null ? (
                  <>
                    {formatCondition(garment)}
                    {garment.condition && garment.conditionScore == null && (
                      <span className="text-muted"> · {GARMENT_CONDITION_INFO[garment.condition].hint.toLowerCase()}</span>
                    )}
                  </>
                ) : (
                  <span className="text-muted">Sin registrar (márcalo en Editar)</span>
                )}
              </Row>
              {garment.size && <Row label="Talla">{garment.size}</Row>}
              {garment.fit && <Row label="Corte">{GARMENT_FIT_LABELS[garment.fit]}</Row>}
              {garment.material && <Row label="Material">{garment.material}</Row>}
              {garment.brand && <Row label="Marca">{garment.brand}</Row>}
              {garment.occasions.length > 0 && (
                <Row label="Ocasiones">{garment.occasions.map((occasion) => OCCASION_LABELS[occasion]).join(", ")}</Row>
              )}
              {garment.styles.length > 0 && <Row label="Estilo">{garment.styles.map((style) => STYLE_LABELS[style]).join(", ")}</Row>}
              {uses > 0 && (
                <Row label="Últimos usos">
                  {garment.wornDates
                    .slice(-5)
                    .reverse()
                    .map((day) => formatShortDate(day))
                    .join(" · ")}
                </Row>
              )}
            </dl>

            {garment.description && <p className="text-sm leading-relaxed text-ink/80">{garment.description}</p>}
            {garment.ai && <p className="text-xs text-muted">Etiquetada con IA ({garment.ai.model}).</p>}

            <GarmentAnalysis
              garment={garment}
              onReview={(review) =>
                void saveGarmentReview(user.uid, garment.id, review).catch(() =>
                  setMessage({ kind: "error", text: "El análisis salió, pero no se pudo guardar con la prenda. Revisa tu conexión." }),
                )
              }
            />

            <StatusMessage message={message} />

            <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-line pt-4 text-sm">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setEditing(formValuesFromGarment(garment));
                  setMessage(null);
                  setConfirmingDelete(false);
                }}
                className="flex items-center gap-1.5 font-semibold hover:underline disabled:opacity-40"
              >
                <Pencil className="size-4" /> Editar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => setGarmentArchived(user.uid, garment.id, !garment.archived),
                    garment.archived ? "Volvió a tu clóset." : "Archivada: ya no aparece en el clóset ni en la cabina.",
                  )
                }
                className="flex items-center gap-1.5 font-semibold hover:underline disabled:opacity-40"
              >
                {garment.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
                {garment.archived ? (garment.retired ? "Regresar al clóset" : "Sacar del archivo") : "Archivar"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmingDelete(true)}
                className="flex items-center gap-1.5 font-semibold text-danger hover:underline disabled:opacity-40"
              >
                <Trash2 className="size-4" /> Eliminar
              </button>
            </div>

            {confirmingDelete && (
              <div role="alertdialog" aria-label="Confirmar eliminación" className="flex flex-col gap-3 border border-danger/50 bg-danger/5 p-4">
                <p className="text-sm">
                  ¿Eliminar <strong>{garment.name}</strong> para siempre? También se borra su foto. Si solo ya no la usas,
                  mejor archívala.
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
        )}
      </div>

      <GarmentOutfits garment={garment} />
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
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
