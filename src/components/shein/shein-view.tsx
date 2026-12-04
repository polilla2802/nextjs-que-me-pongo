"use client";

import { Loader2, ShoppingBag, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { INPUT, NumberField } from "@/components/ui/field";
import { toAiProfile, toCatalogKeeping } from "@/lib/cabina/catalog";
import { AiRequestError, describeAiError, requestShopping } from "@/lib/client/ai-fetch";
import { ImagePrepError, prepareGarmentImage } from "@/lib/client/image";
import { useToday } from "@/lib/client/use-today";
import { describeSaveError } from "@/lib/data/garments";
import { useGarments } from "@/lib/data/garments-context";
import { useProfile } from "@/lib/data/profile-context";
import { deleteShoppingList, saveProductPhoto, saveShoppingList, useShoppingLists } from "@/lib/data/shopping";
import { useTryOns } from "@/lib/data/tryons";
import { formatShortDate, localDateKey } from "@/lib/dates";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import { formatApproxMXN, formatMXN, pluralize } from "@/lib/format";
import type { ClothingLine } from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import type { ProfileDraft } from "@/lib/schemas/profile";
import {
  canTryOnSuggestion,
  formatPriceRange,
  GOAL_MAX_LENGTH,
  SHOPPING_GOAL_PRESETS,
  shoppingTotal,
  type ProductPhoto,
  type ShoppingList,
  type ShoppingSizes,
  type ShoppingSuggestion,
} from "@/lib/schemas/shopping";
import type { TryOnRecord } from "@/lib/schemas/tryon";
import { useTryOn } from "@/lib/store/try-on";
import { SheinCard } from "./shein-card";

const NO_GARMENTS: Garment[] = [];
const NO_LISTS: ShoppingList[] = [];
const MIN_BUDGET = 50;

function sizesOf(profile: ProfileDraft): ShoppingSizes {
  const sizes = profile.sizes ?? {};
  return { top: sizes.top, bottom: sizes.bottom, waistIn: sizes.waistIn, shoeMx: sizes.shoeMx };
}

/** "s3" de la lista "abc" → "abc:s3": así se ligan las fotos, los try-ons y los avisos de cada tarjeta. */
function cardKey(listId: string, suggestionId: string): string {
  return `${listId}:${suggestionId}`;
}

/** Compras en SHEIN: la IA arma una lista de lo que le falta a tu clóset; tú lo buscas y te lo pruebas. */
export function SheinView() {
  const user = useCurrentUser();
  const profileState = useProfile();
  const garmentsState = useGarments();
  const listsState = useShoppingLists(user.uid);
  const tryOnsState = useTryOns(user.uid);
  const tryOn = useTryOn();
  const today = useToday();
  const searchParams = useSearchParams();
  const listParam = searchParams.get("lista");

  // `?buscar=` viene de La Cabina (lo que le faltó a tu clóset): llena lo que buscas. La página puede seguir viva
  // de una visita anterior (Next la conserva al navegar), así que se vuelve a llenar cada vez que cambia.
  const buscar = searchParams.get("buscar");
  const [goal, setGoal] = useState(() => (buscar ?? "").slice(0, GOAL_MAX_LENGTH));
  const [prefill, setPrefill] = useState(buscar);
  if (buscar !== prefill) {
    setPrefill(buscar);
    if (buscar) setGoal(buscar.slice(0, GOAL_MAX_LENGTH));
  }
  const [budget, setBudget] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyCard, setBusyCard] = useState<string | null>(null);
  const [cardError, setCardError] = useState<{ key: string; message: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Al volver a la página no deben quedar avisos ni confirmaciones viejas.
  useLayoutEffect(
    () => () => {
      setCardError(null);
      setConfirmDelete(false);
    },
    [],
  );

  const profile = useMemo<ProfileDraft>(() => (profileState.status === "ready" ? profileState.profile : {}), [profileState]);
  const garments = garmentsState.status === "ready" ? garmentsState.garments : NO_GARMENTS;
  const byId = useMemo(() => new Map(garments.map((garment) => [garment.id, garment])), [garments]);
  const lists = listsState.status === "ready" ? listsState.lists : NO_LISTS;
  const selected = lists.find((list) => list.id === listParam) ?? lists[0] ?? null;
  const clothingLine = profile.clothingLine ?? null;

  // El try-on más reciente de cada producto (los try-ons ya vienen del más nuevo al más viejo).
  const tryOnsByProduct = useMemo(() => {
    const map = new Map<string, TryOnRecord>();
    if (tryOnsState.status !== "ready") return map;
    for (const record of tryOnsState.tryOns) {
      if (!record.product) continue;
      const key = cardKey(record.product.listId, record.product.suggestionId);
      if (!map.has(key)) map.set(key, record);
    }
    return map;
  }, [tryOnsState]);

  /** Cambia de lista sin pedir nada al servidor; atrás y adelante la restauran. */
  const showList = useCallback((id: string | null) => {
    window.history.pushState(null, "", id ? `/shein?lista=${encodeURIComponent(id)}` : "/shein");
    setConfirmDelete(false);
  }, []);

  async function generate() {
    const text = goal.trim();
    if (text.length < 3) {
      setError("Escribe qué buscas, por ejemplo «ropa para el trabajo», o elige un atajo.");
      return;
    }
    if (budget != null && budget < MIN_BUDGET) {
      setError(`El presupuesto mínimo es de ${formatMXN(MIN_BUDGET)}.`);
      return;
    }
    if (garmentsState.status !== "ready" || profileState.status !== "ready" || loading) return;
    setLoading(true);
    setError(null);
    const budgetMXN = budget != null ? Math.round(budget) : null;
    try {
      const response = await requestShopping({
        goal: text,
        budgetMXN,
        today,
        profile: toAiProfile(profile, new Date()),
        sizes: sizesOf(profile),
        maxPricePerItemMXN: profile.budgetMXN ?? null,
        // Todo lo que no está archivado, con lo de la lavandería: sigue siendo tuyo.
        catalog: toCatalogKeeping(garments, []),
      });
      const id = await saveShoppingList(user.uid, { goal: text, budgetMXN, response });
      showList(id);
    } catch (failure) {
      setError(failure instanceof AiRequestError ? describeAiError(failure) : describeSaveError(failure));
    } finally {
      setLoading(false);
    }
  }

  function openTryOn(list: ShoppingList, suggestion: ShoppingSuggestion, photo: ProductPhoto) {
    if (!canTryOnSuggestion(suggestion)) return;
    tryOn.open({
      product: {
        listId: list.id,
        suggestionId: suggestion.id,
        name: suggestion.name,
        type: suggestion.type,
        category: suggestion.category,
        photo: { url: photo.url, thumbUrl: photo.thumbUrl },
      },
      formality: suggestion.formality,
      title: suggestion.name,
    });
  }

  /** «Ya lo encontré»: sube la foto del producto y abre la cabina de prueba (ahí se ve el costo antes de gastar). */
  async function uploadPhoto(list: ShoppingList, suggestion: ShoppingSuggestion, file: File) {
    const key = cardKey(list.id, suggestion.id);
    setBusyCard(key);
    setCardError(null);
    try {
      const image = await prepareGarmentImage(file);
      const photo = await saveProductPhoto(user.uid, list.id, suggestion.id, image, list.photos[suggestion.id]);
      openTryOn(list, suggestion, photo);
    } catch (failure) {
      setCardError({ key, message: failure instanceof ImagePrepError ? failure.message : describeSaveError(failure) });
    } finally {
      setBusyCard(null);
    }
  }

  async function removeList(list: ShoppingList) {
    setDeleting(true);
    setError(null);
    try {
      await deleteShoppingList(user.uid, list);
      setConfirmDelete(false);
      showList(null);
    } catch (failure) {
      setError(describeSaveError(failure));
    } finally {
      setDeleting(false);
    }
  }

  const ready = garmentsState.status === "ready" && profileState.status === "ready";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-wide md:text-3xl">Compras en SHEIN</h1>
        <p className="mt-1 text-sm text-muted">
          Dime qué buscas y te armo una lista de lo que le falta a tu clóset, con tu talla y el precio estimado. Tú lo buscas en
          SHEIN y, si lo encuentras, te lo pruebas aquí.
        </p>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[19rem_minmax(0,1fr)]">
        <form
          aria-label="Armar una lista"
          className="flex flex-col gap-4 border border-line p-4 lg:sticky lg:top-36"
          onSubmit={(event) => {
            event.preventDefault();
            void generate();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="shein-goal" className="text-sm font-semibold">
              ¿Qué buscas?
            </label>
            <textarea
              id="shein-goal"
              rows={3}
              maxLength={GOAL_MAX_LENGTH}
              value={goal}
              onChange={(event) => setGoal(event.target.value)}
              placeholder="Por ejemplo: algo para una boda de día, o lo que me falta para el invierno"
              className={cn(INPUT, "h-auto py-2")}
            />
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Atajos">
            {SHOPPING_GOAL_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                aria-pressed={goal === preset.goal}
                onClick={() => setGoal(preset.goal)}
                className={cn(
                  "border px-2.5 py-1 text-xs transition-colors",
                  goal === preset.goal ? "border-ink bg-ink text-paper" : "border-line hover:border-ink",
                )}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <NumberField
            label="Presupuesto para toda la lista"
            unit="MXN"
            optional
            value={budget}
            onChange={setBudget}
            placeholder="1500"
            hint={
              profile.budgetMXN
                ? `Ninguna prenda pasa de ${formatMXN(profile.budgetMXN)}, el máximo por prenda de tu perfil.`
                : "Si lo dejas vacío, la IA sugiere precios razonables."
            }
          />
          <Button type="submit" variant="accent" disabled={!ready || loading}>
            {loading ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <Sparkles className="size-4" />}
            {loading ? "Armando tu lista…" : "Armar mi lista"}
          </Button>
          <p className="text-xs text-muted">
            Usa las fichas de tus prendas, no las fotos. Cada lista cuesta alrededor de un peso y tarda de 15 a 40 segundos.
          </p>
          {error && (
            <p role="alert" className="flex items-start gap-2 text-sm text-danger">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" /> {error}
            </p>
          )}
        </form>

        <section aria-label="Tus listas" className="flex min-w-0 flex-col gap-5">
          {lists.length > 1 && (
            <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Mis listas">
              {lists.map((list) => (
                <button
                  key={list.id}
                  type="button"
                  aria-pressed={selected?.id === list.id}
                  onClick={() => showList(list.id)}
                  className={cn(
                    "flex max-w-56 shrink-0 flex-col items-start border px-3 py-1.5 text-left transition-colors",
                    selected?.id === list.id ? "border-ink bg-ink text-paper" : "border-line hover:border-ink",
                  )}
                >
                  <span className="line-clamp-1 text-xs font-semibold">{list.goal || "Lista"}</span>
                  <span className={cn("text-[11px]", selected?.id === list.id ? "text-paper/70" : "text-muted")}>
                    {list.createdAt ? formatShortDate(localDateKey(list.createdAt)) : "Guardando…"} ·{" "}
                    {pluralize(list.suggestions.length, "prenda", "prendas")}
                  </span>
                </button>
              ))}
            </div>
          )}

          {loading && <LoadingGrid />}

          {!loading && listsState.status === "loading" && <LoadingGrid quiet />}

          {!loading && listsState.status === "error" && (
            <EmptyState icon={TriangleAlert} title="Algo salió mal">
              {listsState.message}
            </EmptyState>
          )}

          {!loading && listsState.status === "ready" && !selected && (
            <EmptyState icon={ShoppingBag} title="Aún no tienes listas">
              Escribe qué buscas o elige un atajo y presiona «Armar mi lista». La IA revisa tu clóset y te dice qué te falta, con
              tu talla y un precio estimado.
            </EmptyState>
          )}

          {!loading && selected && (
            <ListView
              list={selected}
              byId={byId}
              tryOnsByProduct={tryOnsByProduct}
              clothingLine={clothingLine}
              busyCard={busyCard}
              cardError={cardError}
              confirmDelete={confirmDelete}
              deleting={deleting}
              onAskDelete={setConfirmDelete}
              onDelete={() => void removeList(selected)}
              onPhoto={(suggestion, file) => void uploadPhoto(selected, suggestion, file)}
              onTryOn={(suggestion) => {
                const photo = selected.photos[suggestion.id];
                if (photo) openTryOn(selected, suggestion, photo);
              }}
            />
          )}
        </section>
      </div>
    </div>
  );
}

function ListView({
  list,
  byId,
  tryOnsByProduct,
  clothingLine,
  busyCard,
  cardError,
  confirmDelete,
  deleting,
  onAskDelete,
  onDelete,
  onPhoto,
  onTryOn,
}: {
  list: ShoppingList;
  byId: ReadonlyMap<string, Garment>;
  tryOnsByProduct: ReadonlyMap<string, TryOnRecord>;
  clothingLine: ClothingLine | null;
  busyCard: string | null;
  cardError: { key: string; message: string } | null;
  confirmDelete: boolean;
  deleting: boolean;
  onAskDelete: (ask: boolean) => void;
  onDelete: () => void;
  onPhoto: (suggestion: ShoppingSuggestion, file: File) => void;
  onTryOn: (suggestion: ShoppingSuggestion) => void;
}) {
  const total = shoppingTotal(list.suggestions);
  const overBudget = list.budgetMXN != null && total.priced > 0 && total.min > list.budgetMXN;
  const single = list.suggestions.length === 1;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-2 border-b border-line pb-4">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">
          Tu lista{list.createdAt ? ` · ${formatShortDate(localDateKey(list.createdAt))}` : ""}
        </p>
        <h2 className="font-display text-lg font-extrabold uppercase leading-tight tracking-wide md:text-xl">{list.goal || "Lista de compras"}</h2>
        {list.summary && <p className="text-sm">{list.summary}</p>}
        {total.priced > 0 && (
          <p className="text-sm">
            {total.priced === list.suggestions.length ? "Toda la lista" : `${pluralize(total.priced, "prenda", "prendas")} con precio`}:{" "}
            <strong className="text-accent">{formatPriceRange(total.min, total.max, formatMXN)}</strong>
            {list.budgetMXN != null && (
              <span className="text-muted">
                {" "}
                · tu presupuesto: {formatMXN(list.budgetMXN)}
                {overBudget ? " (las más importantes van primero)" : ""}
              </span>
            )}
          </p>
        )}
        <p className="text-xs text-muted">
          Los precios son un estimado de la IA: revisa el real en SHEIN.
          {list.estimatedUSD != null ? ` Esta lista costó ${formatApproxMXN(list.estimatedUSD)}.` : ""}
        </p>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {confirmDelete ? (
            <div role="alertdialog" aria-label="Confirmar" className="flex flex-wrap items-center gap-2">
              <span>¿Borrar esta lista? Las fotos de tu probador se quedan.</span>
              <Button size="sm" className="bg-danger hover:bg-danger/90" onClick={onDelete} disabled={deleting}>
                {deleting ? "Borrando…" : "Borrar"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => onAskDelete(false)} disabled={deleting}>
                Cancelar
              </Button>
            </div>
          ) : (
            <button type="button" onClick={() => onAskDelete(true)} className="flex items-center gap-1 text-muted hover:text-danger">
              <Trash2 aria-hidden className="size-3.5" /> Borrar lista
            </button>
          )}
        </div>
      </header>

      <ul className={cn("grid gap-x-4 gap-y-8", single ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" : "grid-cols-2 sm:grid-cols-3 xl:grid-cols-4")}>
        {list.suggestions.map((suggestion) => {
          const key = cardKey(list.id, suggestion.id);
          return (
            <li key={suggestion.id}>
              <SheinCard
                suggestion={suggestion}
                photo={list.photos[suggestion.id]}
                tryOn={tryOnsByProduct.get(key)}
                pairs={suggestion.pairsWith.map((id) => byId.get(id)).filter((garment): garment is Garment => garment != null)}
                clothingLine={clothingLine}
                busy={busyCard === key}
                error={cardError?.key === key ? cardError.message : null}
                onPhoto={(file) => onPhoto(suggestion, file)}
                onTryOn={() => onTryOn(suggestion)}
              />
            </li>
          );
        })}
      </ul>

      <p className="text-xs text-muted">
        ¿Lo encontraste? Guarda la foto del producto (o haz una captura) y súbela con «Ya lo encontré»: la cabina te la prueba
        sobre tu foto de cuerpo completo. Los accesorios no se prueban.
      </p>
    </div>
  );
}

/** Mientras Claude arma la lista: tarjetas vacías con el aviso de cuánto tarda. */
function LoadingGrid({ quiet = false }: { quiet?: boolean }) {
  return (
    <div className="flex flex-col gap-4" role={quiet ? undefined : "status"} aria-live={quiet ? undefined : "polite"}>
      {!quiet && (
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Loader2 aria-hidden className="size-4 animate-spin text-accent motion-reduce:animate-none" />
          Revisando tu clóset y buscando qué te falta… tarda de 15 a 40 segundos.
        </p>
      )}
      <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 xl:grid-cols-4" aria-hidden>
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="flex flex-col gap-2">
            <div className="aspect-3/4 animate-pulse bg-surface motion-reduce:animate-none" />
            <div className="h-3 w-4/5 animate-pulse bg-surface motion-reduce:animate-none" />
            <div className="h-3 w-1/2 animate-pulse bg-surface motion-reduce:animate-none" />
          </div>
        ))}
      </div>
    </div>
  );
}
