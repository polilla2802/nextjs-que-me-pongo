"use client";

import { Camera, CheckCircle2, ImagePlus, Images, RotateCcw, Sparkles, TriangleAlert } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { analyzeGarmentPhotos, describeAiError } from "@/lib/client/ai-fetch";
import { base64ToDataUrl, ImagePrepError, prepareGarmentImage, type PreparedImage } from "@/lib/client/image";
import { createGarment, describeSaveError } from "@/lib/data/garments";
import { useProfile } from "@/lib/data/profile-context";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import { pluralize } from "@/lib/format";
import {
  defaultSizeFor,
  emptyFormValues,
  formValuesFromTags,
  garmentFormSchema,
  guessNextView,
  MAX_GARMENT_PHOTOS,
  PHOTO_VIEW_LABELS,
  type GarmentFormValues,
  type PhotoView,
} from "@/lib/schemas/garment";
import { GarmentForm, toFieldErrors, type GarmentFormErrors } from "./garment-form";
import { AddPhotoTile, PhotoGallery, PhotoTools } from "./photo-gallery";

/** Prendas que se procesan a la vez (preparar fotos + IA) y máximo por tanda. */
const CONCURRENCY = 2;
const MAX_BATCH = 12;

type DraftPhoto = {
  key: string;
  status: "preparing" | "ready";
  image: PreparedImage | null;
  view: PhotoView;
  /** De dónde salió la vista: la IA, una suposición o la persona. */
  viewSource: "ai" | "guess" | "user";
};

type DraftStatus = "preparing" | "analyzing" | "review" | "rejected" | "failed" | "saving" | "saved";

type Draft = {
  key: string;
  status: DraftStatus;
  /** Galería de la prenda; la primera foto lista es la principal. La IA las ve todas al llenar la ficha. */
  photos: DraftPhoto[];
  values: GarmentFormValues | null;
  aiModel: string | null;
  /** Las fotos que vio la IA al llenar la ficha: si agregas otras, se ofrece volver a analizar. */
  analyzedKeys: string[] | null;
  /** Motivo de rechazo de la IA o mensaje de error. */
  note: string | null;
  /** Aviso sobre fotos que no se pudieron leer. */
  photoNote: string | null;
  errors: GarmentFormErrors;
};

const STATUS_LABELS: Record<DraftStatus, string> = {
  preparing: "Preparando",
  analyzing: "Analizando",
  review: "Revisar",
  rejected: "Revisar",
  failed: "Error",
  saving: "Guardando",
  saved: "Guardada",
};

const UNSAVED: ReadonlyArray<DraftStatus> = ["preparing", "analyzing", "review", "rejected", "saving"];

let keySequence = 0;
function nextKey(prefix: string): string {
  keySequence += 1;
  return `${prefix}-${keySequence}`;
}

function isImageFile(file: File): boolean {
  return file.type.startsWith("image/") || /\.(heic|heif)$/i.test(file.name);
}

/** Vuelve a suponer las vistas que nadie eligió, a partir de la principal (ya etiquetada por la IA). */
function reguessViews(photos: DraftPhoto[]): DraftPhoto[] {
  const seen: PhotoView[] = [];
  return photos.map((photo) => {
    const view = photo.viewSource === "guess" ? guessNextView(seen) : photo.view;
    seen.push(view);
    return view === photo.view ? photo : { ...photo, view };
  });
}

function newDraftPhotos(count: number, existing: ReadonlyArray<PhotoView> = []): DraftPhoto[] {
  const seen = [...existing];
  return Array.from({ length: count }, () => {
    const view = guessNextView(seen);
    seen.push(view);
    return { key: nextKey("foto"), status: "preparing" as const, image: null, view, viewSource: "guess" as const };
  });
}

function readyPhotos(draft: Draft): DraftPhoto[] {
  return draft.photos.filter((photo) => photo.status === "ready" && photo.image);
}

/** Lo que la IA no llena: se queda al volver a analizar. */
function keptOnReanalysis(values: GarmentFormValues): Partial<GarmentFormValues> {
  return { size: values.size, brand: values.brand, priceMXN: values.priceMXN, condition: values.condition, conditionScore: values.conditionScore };
}

/** Fotos de la prenda que no vio la IA al llenar la ficha. */
function photosAfterAnalysis(draft: Draft): number {
  if (!draft.analyzedKeys) return 0;
  return readyPhotos(draft).filter((photo) => !draft.analyzedKeys!.includes(photo.key)).length;
}

/**
 * Alta de prendas: fotos → compresión → etiquetas de la IA (con todas las fotos de la prenda, por si el estampado va
 * atrás) → revisión → Storage + Firestore. Cada prenda puede tener varias fotos (frente, espalda, detalles).
 */
export function AddGarments() {
  const user = useCurrentUser();
  const profile = useProfile();
  const sizes = profile.status === "ready" ? profile.profile.sizes : undefined;

  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [pendingFiles, setPendingFiles] = useState<File[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const queue = useRef<Array<{ draftKey: string; items: Array<{ key: string; file: File }> }>>([]);
  const running = useRef(0);
  const discarded = useRef(new Set<string>());
  // Las prendas como están ahora, para el trabajo que termina después (preparar fotos tarda).
  const draftsRef = useRef(drafts);
  useEffect(() => {
    draftsRef.current = drafts;
  }, [drafts]);

  const pending = drafts.filter((draft) => draft.status !== "saved");
  const savedCount = drafts.length - pending.length;
  const current = pending.find((draft) => draft.key === selectedKey) ?? pending[0] ?? null;
  const hasUnsaved = drafts.some((draft) => UNSAVED.includes(draft.status));

  // Avisa antes de cerrar la pestaña con prendas sin guardar.
  useEffect(() => {
    if (!hasUnsaved) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsaved]);

  function updateDraft(key: string, change: (draft: Draft) => Draft) {
    setDrafts((list) => list.map((draft) => (draft.key === key ? change(draft) : draft)));
  }

  function patchDraft(key: string, patch: Partial<Draft>) {
    updateDraft(key, (draft) => ({ ...draft, ...patch }));
  }

  function patchPhoto(draftKey: string, photoKey: string, patch: Partial<DraftPhoto>) {
    updateDraft(draftKey, (draft) => ({
      ...draft,
      photos: draft.photos.map((photo) => (photo.key === photoKey ? { ...photo, ...patch } : photo)),
    }));
  }

  /** Una foto que no se pudo leer sale de la galería y deja un aviso. */
  function dropPhoto(draftKey: string, photoKey: string, message: string) {
    updateDraft(draftKey, (draft) => ({
      ...draft,
      photos: draft.photos.filter((photo) => photo.key !== photoKey),
      photoNote: message,
    }));
  }

  /**
   * La IA llena la ficha viendo todas las fotos (la principal primero). Al volver a analizar se quedan la talla, la
   * marca, el precio y el estado, que la IA no llena.
   */
  async function analyze(draftKey: string, photos: ReadonlyArray<{ key: string; image: PreparedImage }>) {
    if (discarded.current.has(draftKey) || !photos.length) return;
    patchDraft(draftKey, { status: "analyzing", note: null });
    try {
      const { tags, model, analyzed } = await analyzeGarmentPhotos(photos.map((photo) => photo.image));
      const seen = photos.slice(0, analyzed).map((photo) => photo.key);
      const fresh = formValuesFromTags(tags, defaultSizeFor(tags.category, sizes));
      updateDraft(draftKey, (draft) => ({
        ...draft,
        photos: reguessViews(
          draft.photos.map((photo) => {
            const view = tags.photoViews[seen.indexOf(photo.key)];
            return view && photo.viewSource !== "user" ? { ...photo, view, viewSource: "ai" } : photo;
          }),
        ),
        values: draft.values && draft.aiModel ? { ...fresh, ...keptOnReanalysis(draft.values) } : fresh,
        analyzedKeys: seen,
        aiModel: model,
        status: tags.isGarment ? "review" : "rejected",
        note: tags.isGarment ? null : (tags.rejectionReason ?? "No parece una prenda."),
      }));
    } catch (error) {
      updateDraft(draftKey, (draft) =>
        // Si ya tenía ficha (volver a analizar), no se pierde: solo se avisa.
        draft.values && draft.aiModel
          ? { ...draft, status: "review", note: describeAiError(error) }
          : { ...draft, status: "failed", note: describeAiError(error) },
      );
    }
  }

  /** Analiza con las fotos que estén listas ahora. */
  function reanalyze(draft: Draft) {
    void analyze(
      draft.key,
      readyPhotos(draft).map((photo) => ({ key: photo.key, image: photo.image! })),
    );
  }

  /** Prepara todas las fotos de una prenda en orden y luego la IA las ve juntas. */
  async function processDraft(draftKey: string, items: Array<{ key: string; file: File }>) {
    const prepared = new Map<string, PreparedImage>();
    let firstError: string | null = null;
    for (const item of items) {
      if (discarded.current.has(draftKey)) return;
      try {
        const image = await prepareGarmentImage(item.file);
        prepared.set(item.key, image);
        patchPhoto(draftKey, item.key, { status: "ready", image });
      } catch (error) {
        const message = error instanceof ImagePrepError ? error.message : "No se pudo leer la foto.";
        firstError ??= message;
        dropPhoto(draftKey, item.key, items.length > 1 ? `Una foto no se pudo leer: ${message}` : message);
      }
    }
    if (discarded.current.has(draftKey)) return;
    // En el orden de ahora: mientras se preparaban, la persona pudo cambiar la principal o quitar fotos.
    const latest = draftsRef.current.find((draft) => draft.key === draftKey)?.photos ?? [];
    const inOrder = latest.flatMap((photo) => {
      const image = photo.image ?? prepared.get(photo.key);
      return image ? [{ key: photo.key, image }] : [];
    });
    const photos = inOrder.length ? inOrder : items.flatMap((item) => (prepared.has(item.key) ? [{ key: item.key, image: prepared.get(item.key)! }] : []));
    if (photos.length) await analyze(draftKey, photos);
    else patchDraft(draftKey, { status: "failed", note: firstError ?? "No se pudo leer la foto.", photoNote: null });
  }

  function pump() {
    while (running.current < CONCURRENCY && queue.current.length > 0) {
      const job = queue.current.shift()!;
      running.current += 1;
      void processDraft(job.draftKey, job.items).finally(() => {
        running.current -= 1;
        pump();
      });
    }
  }

  /** Crea una prenda por grupo de fotos y las pone en la cola. */
  function startDrafts(groups: File[][]) {
    const room = Math.max(0, MAX_BATCH - pending.length);
    const accepted = groups.slice(0, room);
    setNotice(
      accepted.length < groups.length
        ? `Se agregaron ${accepted.length} de ${groups.length} prendas: guarda las que llevas para subir más (máximo ${MAX_BATCH} a la vez).`
        : null,
    );
    if (!accepted.length) return;
    const created = accepted.map((files) => {
      const photos = newDraftPhotos(files.length);
      const draft: Draft = {
        key: nextKey("prenda"),
        status: "preparing",
        photos,
        values: null,
        aiModel: null,
        analyzedKeys: null,
        note: null,
        photoNote: null,
        errors: {},
      };
      return { draft, items: photos.map((photo, index) => ({ key: photo.key, file: files[index] })) };
    });
    setDrafts((previous) => [...previous, ...created.map((item) => item.draft)]);
    if (!current) setSelectedKey(created[0].draft.key);
    queue.current.push(...created.map((item) => ({ draftKey: item.draft.key, items: item.items })));
    pump();
  }

  function onFilesChosen(list: FileList | File[] | null) {
    const files = Array.from(list ?? []).filter(isImageFile);
    if (!files.length) {
      setNotice("Elige fotos (JPG, PNG o HEIC).");
      return;
    }
    // Con varias fotos hay que saber si son de la misma prenda o de prendas distintas.
    if (files.length > 1) {
      setNotice(null);
      setPendingFiles(files);
      return;
    }
    startDrafts([files]);
  }

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    onFilesChosen(event.target.files);
    event.target.value = ""; // Permite volver a elegir la misma foto.
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    onFilesChosen(event.dataTransfer.files);
  }

  function groupPending(sameGarment: boolean) {
    if (!pendingFiles) return;
    startDrafts(sameGarment ? [pendingFiles.slice(0, MAX_GARMENT_PHOTOS)] : pendingFiles.map((file) => [file]));
    setPendingFiles(null);
  }

  /** Agrega más fotos (espalda, detalles) a una prenda que ya está en la lista. */
  async function addPhotos(draftKey: string, files: File[]) {
    const draft = drafts.find((item) => item.key === draftKey);
    if (!draft) return;
    const images = files.filter(isImageFile);
    const accepted = images.slice(0, Math.max(0, MAX_GARMENT_PHOTOS - draft.photos.length));
    if (images.length > accepted.length) setNotice(`Una prenda puede tener hasta ${MAX_GARMENT_PHOTOS} fotos.`);
    if (!accepted.length) return;
    const created = newDraftPhotos(
      accepted.length,
      draft.photos.map((photo) => photo.view),
    );
    updateDraft(draftKey, (item) => ({ ...item, photos: [...item.photos, ...created], photoNote: null }));
    for (const [index, file] of accepted.entries()) {
      try {
        const image = await prepareGarmentImage(file);
        patchPhoto(draftKey, created[index].key, { status: "ready", image });
      } catch (error) {
        dropPhoto(draftKey, created[index].key, error instanceof ImagePrepError ? error.message : "No se pudo leer la foto.");
      }
    }
  }

  function makeMain(draftKey: string, photoKey: string) {
    updateDraft(draftKey, (draft) => ({
      ...draft,
      photos: [...draft.photos.filter((photo) => photo.key === photoKey), ...draft.photos.filter((photo) => photo.key !== photoKey)],
    }));
  }

  function removePhoto(draftKey: string, photoKey: string) {
    updateDraft(draftKey, (draft) =>
      draft.photos.length > 1 ? { ...draft, photos: draft.photos.filter((photo) => photo.key !== photoKey) } : draft,
    );
  }

  function discard(key: string) {
    discarded.current.add(key);
    queue.current = queue.current.filter((job) => job.draftKey !== key);
    setDrafts((list) => list.filter((draft) => draft.key !== key));
  }

  function editValues(key: string, patch: Partial<GarmentFormValues>) {
    updateDraft(key, (draft) => {
      if (!draft.values) return draft;
      const errors = { ...draft.errors };
      for (const field of Object.keys(patch)) delete errors[field];
      return { ...draft, values: { ...draft.values, ...patch }, errors, note: null };
    });
  }

  async function save(draft: Draft) {
    if (!draft.values) return;
    if (draft.photos.some((photo) => photo.status === "preparing")) {
      patchDraft(draft.key, { note: "Espera a que terminen de prepararse las fotos." });
      return;
    }
    const photos = readyPhotos(draft);
    const result = garmentFormSchema.safeParse(draft.values);
    if (!result.success) {
      patchDraft(draft.key, { errors: toFieldErrors(result.error.issues), note: "Revisa los campos marcados." });
      return;
    }
    if (!photos.length) {
      patchDraft(draft.key, { note: "La prenda necesita al menos una foto." });
      return;
    }
    patchDraft(draft.key, { status: "saving", errors: {}, note: null });
    try {
      await createGarment(user.uid, {
        fields: result.data,
        photos: photos.map((photo) => ({ image: photo.image!, view: photo.view })),
        aiModel: draft.aiModel,
      });
      patchDraft(draft.key, { status: "saved" });
    } catch (error) {
      patchDraft(draft.key, { status: "review", note: describeSaveError(error) });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <nav aria-label="Ruta" className="text-sm text-muted">
          <Link href="/closet" className="hover:text-ink hover:underline">
            Mi clóset
          </Link>
          <span aria-hidden> / </span>
          <span className="text-ink">Agregar prendas</span>
        </nav>
        <h1 className="mt-1 font-display text-2xl font-extrabold uppercase tracking-wide md:text-3xl">Agregar prendas</h1>
        <p className="mt-1 text-sm text-muted">La IA llena la ficha viendo todas las fotos de la prenda; tú la revisas antes de guardar.</p>
      </div>

      <section
        aria-label="Elegir fotos"
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center gap-4 border border-dashed px-5 text-center transition-colors",
          drafts.length ? "py-5" : "py-10 md:py-14",
          dragging ? "border-ink bg-surface" : "border-ink/30 bg-surface/50",
        )}
      >
        {!drafts.length && <Camera aria-hidden className="size-10 text-muted" strokeWidth={1.4} />}

        {pendingFiles ? (
          <div role="group" aria-label="Agrupar fotos" className="flex w-full max-w-xl flex-col gap-3 border border-ink bg-paper p-4 text-left">
            <p className="flex items-center gap-2 font-semibold">
              <Images className="size-5 shrink-0" /> Elegiste {pendingFiles.length} fotos. ¿Son de la misma prenda?
            </p>
            <p className="text-sm text-muted">
              Por ejemplo, el frente y la espalda de una playera. La IA las ve todas (así nota un estampado atrás) y la primera
              será la principal.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => groupPending(true)}>
                Sí, una prenda
              </Button>
              <Button size="sm" variant="secondary" onClick={() => groupPending(false)}>
                No, una prenda por foto
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPendingFiles(null)}>
                Cancelar
              </Button>
            </div>
            {pendingFiles.length > MAX_GARMENT_PHOTOS && (
              <p className="text-xs text-muted">Una prenda puede tener hasta {MAX_GARMENT_PHOTOS} fotos: se usarán las primeras {MAX_GARMENT_PHOTOS}.</p>
            )}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap justify-center gap-3">
              <label
                className={buttonClasses({
                  className: "cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink",
                })}
              >
                <Camera className="size-4" /> Tomar foto
                <input type="file" accept="image/*" capture="environment" onChange={onPick} className="sr-only" />
              </label>
              <label
                className={buttonClasses({
                  variant: "secondary",
                  className: "cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink",
                })}
              >
                <ImagePlus className="size-4" /> Elegir fotos
                <input type="file" accept="image/*" multiple onChange={onPick} className="sr-only" />
              </label>
            </div>
            <ul className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-xs text-muted">
              <li>Fondo liso y buena luz</li>
              <li>La principal, de frente y completa</li>
              <li>Agrega espalda y detalles a la misma prenda</li>
              <li className="max-md:hidden">También puedes arrastrar fotos aquí</li>
            </ul>
          </>
        )}
        {notice && (
          <p role="status" className="text-sm text-accent">
            {notice}
          </p>
        )}
      </section>

      {drafts.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted" aria-live="polite">
            {savedCount > 0 ? `${savedCount} de ${drafts.length} guardadas` : pluralize(drafts.length, "prenda", "prendas")}
          </p>
          <ol className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
            {drafts.map((draft, index) => {
              const selected = current?.key === draft.key;
              const cover = readyPhotos(draft)[0];
              return (
                <li key={draft.key} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectedKey(draft.key)}
                    disabled={draft.status === "saved"}
                    aria-current={selected ? "true" : undefined}
                    aria-label={`Prenda ${index + 1}: ${STATUS_LABELS[draft.status]}`}
                    className={cn(
                      "relative block h-28 w-21 overflow-hidden border-2 bg-surface",
                      selected ? "border-ink" : "border-transparent",
                      draft.status === "saved" && "opacity-60",
                    )}
                  >
                    {cover?.image ? (
                      <Image src={cover.image.thumbDataUrl} alt="" fill unoptimized sizes="84px" className="object-cover" />
                    ) : (
                      <span className="skeleton absolute inset-0" />
                    )}
                    {draft.photos.length > 1 && (
                      <span className="absolute right-1 top-1 rounded-full bg-ink/75 px-1.5 text-[10px] font-semibold text-paper">
                        {draft.photos.length}
                      </span>
                    )}
                    <span
                      className={cn(
                        "absolute inset-x-0 bottom-0 px-1 py-0.5 text-center text-[10px] font-semibold uppercase tracking-wide",
                        draft.status === "failed" ? "bg-danger text-paper" : draft.status === "saved" ? "bg-success text-paper" : "bg-ink/80 text-paper",
                      )}
                    >
                      {STATUS_LABELS[draft.status]}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {current ? (
        <DraftReview
          key={current.key}
          draft={current}
          onEdit={(patch) => editValues(current.key, patch)}
          onSave={() => void save(current)}
          onDiscard={() => discard(current.key)}
          onRetry={() => reanalyze(current)}
          onFillManually={() =>
            patchDraft(current.key, {
              status: "review",
              values: current.values ?? emptyFormValues(),
              note: null,
            })
          }
          onAddPhotos={(files) => void addPhotos(current.key, files)}
          onMakeMain={(photoKey) => makeMain(current.key, photoKey)}
          onRemovePhoto={(photoKey) => removePhoto(current.key, photoKey)}
          onViewChange={(photoKey, view) => patchPhoto(current.key, photoKey, { view, viewSource: "user" })}
        />
      ) : (
        savedCount > 0 && (
          <div className="flex flex-col items-center gap-3 border border-line px-6 py-10 text-center">
            <CheckCircle2 aria-hidden className="size-10 text-success" strokeWidth={1.6} />
            <h2 className="font-display text-lg font-extrabold uppercase tracking-wide">
              ¡Listo! {savedCount === 1 ? "Guardaste 1 prenda" : `Guardaste ${savedCount} prendas`}
            </h2>
            <div className="flex flex-wrap justify-center gap-3">
              <Link href="/closet" className={buttonClasses()}>
                Ver mi clóset
              </Link>
              <Button variant="secondary" onClick={() => setDrafts([])}>
                Subir más
              </Button>
            </div>
          </div>
        )
      )}
    </div>
  );
}

type ReviewProps = {
  draft: Draft;
  onEdit: (patch: Partial<GarmentFormValues>) => void;
  onSave: () => void;
  onDiscard: () => void;
  /** Volver a llenar la ficha con la IA (después de un error o al agregar fotos). */
  onRetry: () => void;
  onFillManually: () => void;
  onAddPhotos: (files: File[]) => void;
  onMakeMain: (photoKey: string) => void;
  onRemovePhoto: (photoKey: string) => void;
  onViewChange: (photoKey: string, view: PhotoView) => void;
};

function DraftReview({
  draft,
  onEdit,
  onSave,
  onDiscard,
  onRetry,
  onFillManually,
  onAddPhotos,
  onMakeMain,
  onRemovePhoto,
  onViewChange,
}: ReviewProps) {
  const [photoIndex, setPhotoIndex] = useState(0);
  const working = draft.status === "preparing" || draft.status === "analyzing";
  const saving = draft.status === "saving";
  const ready = readyPhotos(draft);
  const preparingCount = draft.photos.length - ready.length;
  const index = Math.min(photoIndex, Math.max(0, ready.length - 1));
  const shown = ready[index];
  const canEditPhotos = draft.status !== "saving" && draft.status !== "failed";
  const unseenPhotos = draft.status === "review" ? photosAfterAnalysis(draft) : 0;
  const seenCount = draft.analyzedKeys?.length ?? 0;

  return (
    <section aria-label="Revisar prenda" className="grid gap-6 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-10">
      <div className="mx-auto flex w-full max-w-sm flex-col gap-3 md:max-w-none">
        {ready.length ? (
          <PhotoGallery
            photos={ready.map((photo) => ({
              key: photo.key,
              src: base64ToDataUrl(photo.image!.base64),
              thumbSrc: photo.image!.thumbDataUrl,
              width: photo.image!.width,
              height: photo.image!.height,
              label: PHOTO_VIEW_LABELS[photo.view],
            }))}
            index={index}
            onIndexChange={setPhotoIndex}
            alt="Foto de la prenda"
            overlay={
              draft.status === "analyzing" ? (
                <div aria-hidden className="scan-overlay pointer-events-none absolute inset-0">
                  <span className="scan-line" />
                </div>
              ) : null
            }
            addTile={
              canEditPhotos && draft.photos.length < MAX_GARMENT_PHOTOS ? <AddPhotoTile onFiles={onAddPhotos} /> : undefined
            }
          />
        ) : (
          <div className="skeleton aspect-3/4 w-full" />
        )}
        {preparingCount > 0 && <p className="text-xs text-muted">Preparando {pluralize(preparingCount, "foto", "fotos")}…</p>}
        {draft.photoNote && (
          <p role="status" className="text-xs text-danger">
            {draft.photoNote}
          </p>
        )}
        {shown && canEditPhotos && (
          <PhotoTools
            view={shown.view}
            onViewChange={(view) => onViewChange(shown.key, view)}
            isMain={index === 0}
            onMakeMain={() => {
              onMakeMain(shown.key);
              setPhotoIndex(0);
            }}
            canRemove={draft.photos.length > 1}
            onRemove={() => {
              onRemovePhoto(shown.key);
              setPhotoIndex(Math.max(0, index - 1));
            }}
          />
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-5">
        {working && (
          <div role="status" className="flex flex-col gap-3">
            <p className="flex items-center gap-2 font-display text-lg font-extrabold uppercase tracking-wide">
              <Sparkles className="size-5 text-accent" />
              {draft.status === "preparing" ? "Preparando las fotos…" : "Analizando la prenda…"}
            </p>
            <p className="text-sm text-muted">
              La IA identifica el tipo, los colores, el estampado (al frente o atrás), la formalidad y las ocasiones viendo
              todas las fotos. Tarda unos segundos.
            </p>
            <div className="flex flex-col gap-2" aria-hidden>
              <span className="skeleton h-11 w-full" />
              <span className="skeleton h-11 w-2/3" />
              <span className="skeleton h-24 w-full" />
            </div>
          </div>
        )}

        {draft.status === "failed" && (
          <div className="flex flex-col gap-4 border border-danger/40 bg-danger/5 p-4">
            <p role="alert" className="flex items-start gap-2 text-sm">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" /> {draft.note}
            </p>
            <div className="flex flex-wrap gap-3">
              {ready.length > 0 && (
                <>
                  <Button size="sm" onClick={onRetry}>
                    <RotateCcw className="size-3.5" /> Reintentar
                  </Button>
                  <Button size="sm" variant="secondary" onClick={onFillManually}>
                    Llenar a mano
                  </Button>
                </>
              )}
              <Button size="sm" variant="ghost" onClick={onDiscard}>
                Descartar
              </Button>
            </div>
          </div>
        )}

        {draft.status === "rejected" && (
          <div className="flex flex-col gap-4 border border-accent/40 bg-accent-soft p-4">
            <p className="text-sm">
              <strong>La IA dice que esto no parece una prenda:</strong> {draft.note}
            </p>
            <div className="flex flex-wrap gap-3">
              <Button size="sm" onClick={onFillManually}>
                Sí es una prenda
              </Button>
              <Button size="sm" variant="ghost" onClick={onDiscard}>
                Descartar
              </Button>
            </div>
          </div>
        )}

        {(draft.status === "review" || saving) && draft.values && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              onSave();
            }}
            className="flex flex-col gap-6"
          >
            {draft.aiModel && (
              <p className="flex items-center gap-2 bg-surface px-3 py-2 text-xs text-muted">
                <Sparkles className="size-3.5 text-accent" /> Ficha llenada por la IA
                {seenCount > 1 ? ` con ${seenCount} fotos` : ""}. Revisa y corrige lo que haga falta.
              </p>
            )}
            {unseenPhotos > 0 && !saving && (
              <div className="flex flex-col gap-2 border border-brass/70 bg-cream/40 p-3 text-sm sm:flex-row sm:items-center">
                <p className="flex-1">
                  {unseenPhotos === 1 ? "Agregaste una foto" : `Agregaste ${unseenPhotos} fotos`} después del análisis. La IA puede
                  revisar la ficha con todas (por si hay un estampado atrás); se quedan la talla, la marca, el precio y el estado.
                </p>
                <Button size="sm" variant="accent" onClick={onRetry} disabled={preparingCount > 0}>
                  <Sparkles className="size-3.5" /> Volver a analizar
                </Button>
              </div>
            )}
            <fieldset disabled={saving} className="contents">
              <GarmentForm values={draft.values} onChange={onEdit} errors={draft.errors} />
            </fieldset>
            {draft.note && (
              <p role="alert" className="text-sm text-danger">
                {draft.note}
              </p>
            )}
            <div className="flex flex-wrap-reverse items-center justify-between gap-3 border-t border-line pt-4">
              <Button variant="ghost" onClick={onDiscard} disabled={saving} className="max-sm:w-full">
                Descartar
              </Button>
              <Button type="submit" size="lg" disabled={saving || preparingCount > 0} className="max-sm:w-full">
                {saving ? "Guardando…" : `Guardar prenda${ready.length > 1 ? ` (${ready.length} fotos)` : ""}`}
              </Button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
