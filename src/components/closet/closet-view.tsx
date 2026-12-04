"use client";

import { Plus, SearchX, Shirt, SlidersHorizontal, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { PromoBanner } from "@/components/store/promo-banner";
import { Button, buttonClasses } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { Sheet } from "@/components/ui/sheet";
import { PageSkeleton } from "@/components/ui/skeletons";
import { useToday } from "@/lib/client/use-today";
import {
  activeChips,
  activeFilterCount,
  applyFilters,
  clearAllFilters,
  clearFacet,
  facetCounts,
  filtersToSearch,
  parseFilters,
  scopeTitle,
  SORT_KEYS,
  SORT_LABELS,
  toggleFacet,
  type ClosetFilters,
  type FacetKey,
  type SortKey,
} from "@/lib/closet/filters";
import { mostWornId } from "@/lib/closet/stats";
import { setGarmentFavorite, washGarments } from "@/lib/data/garments";
import { useGarments } from "@/lib/data/garments-context";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import type { Garment } from "@/lib/schemas/garment";
import { useOutfitTray } from "@/lib/store/outfit-tray";
import { pluralize } from "@/lib/format";
import { FilterPanel } from "./filter-panel";
import { GarmentCard } from "./garment-card";
import { LaundryBar } from "./laundry-bar";

const NO_GARMENTS: Garment[] = [];

/** Atajos rápidos sobre la cuadrícula, como los chips de tendencias de la tienda. */
const QUICK_FILTERS: ReadonlyArray<{ key: FacetKey; value: string; label: string }> = [
  { key: "estado", value: "favoritas", label: "Favoritas" },
  { key: "estado", value: "sin_usar", label: "Sin usar en 30 días" },
  { key: "estado", value: "nunca_usadas", label: "Nunca usadas" },
  { key: "temporada", value: "invierno", label: "Invierno" },
  { key: "temporada", value: "verano", label: "Verano" },
  { key: "formalidad", value: "formal", label: "Formal" },
  { key: "formalidad", value: "casual", label: "Casual" },
];

/** La tienda del clóset: filtros en la URL, conteos, orden y cuadrícula de prendas. */
export function ClosetView() {
  const user = useCurrentUser();
  const garmentsState = useGarments();
  const tray = useOutfitTray();
  const today = useToday();
  const searchParams = useSearchParams();
  const filters = useMemo(() => parseFilters(searchParams), [searchParams]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);

  // Si la página se oculta al navegar, la hoja de filtros no debe seguir abierta al volver.
  useLayoutEffect(() => () => setSheetOpen(false), []);

  const garments = garmentsState.status === "ready" ? garmentsState.garments : NO_GARMENTS;
  const visible = useMemo(() => applyFilters(garments, filters, today), [garments, filters, today]);
  const counts = useMemo(() => facetCounts(garments, filters, today), [garments, filters, today]);
  const topWornId = useMemo(() => mostWornId(garments), [garments]);

  /** Cambia los filtros sin pedir nada al servidor; atrás y adelante los restauran. */
  const navigate = useCallback((next: ClosetFilters) => {
    const search = filtersToSearch(next);
    window.history.pushState(null, "", search ? `/closet?${search}` : "/closet");
  }, []);

  const toggle = useCallback((key: FacetKey, value: string) => navigate(toggleFacet(filters, key, value)), [filters, navigate]);

  if (garmentsState.status === "idle" || garmentsState.status === "loading") return <PageSkeleton />;
  if (garmentsState.status === "error") {
    return (
      <EmptyState icon={TriangleAlert} title="Algo salió mal">
        {garmentsState.message}
      </EmptyState>
    );
  }

  const title = scopeTitle(filters);
  const chips = activeChips(filters);
  const filterCount = activeFilterCount(filters);

  async function toggleFavorite(garment: Garment) {
    setFavoriteError(null);
    try {
      await setGarmentFavorite(user.uid, garment.id, !garment.favorite);
    } catch {
      setFavoriteError("No se pudo actualizar la favorita. Revisa tu conexión.");
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PromoBanner />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <nav aria-label="Ruta" className="text-sm text-muted">
            {title ? (
              <>
                <Link href="/closet" className="hover:text-ink hover:underline">
                  Mi clóset
                </Link>
                <span aria-hidden> / </span>
                <span className="text-ink">{title}</span>
              </>
            ) : (
              <span className="text-ink">Mi clóset</span>
            )}
          </nav>
          <h1 className="mt-1 font-display text-2xl font-extrabold uppercase tracking-wide md:text-3xl">
            {title ?? "Mi clóset"}
            {garments.length > 0 && <span className="ml-2 align-middle text-sm font-semibold text-muted">({visible.length})</span>}
          </h1>
        </div>
        <Link href="/closet/nueva" className={buttonClasses({ className: "max-md:hidden" })}>
          <Plus className="size-4" /> Agregar prendas
        </Link>
      </div>

      {garments.length === 0 ? (
        <EmptyState
          icon={Shirt}
          title="Tu clóset está vacío"
          action={
            <Link href="/closet/nueva" className={buttonClasses({ variant: "accent", className: "mt-2" })}>
              <Plus className="size-4" /> Subir mi primera prenda
            </Link>
          }
        >
          Tómale foto a tus prendas: la IA las etiqueta y aquí las ves como en una tienda, filtradas por color, tipo y
          ocasión.
        </EmptyState>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <aside aria-label="Filtros" className="hidden lg:block">
            <div className="no-scrollbar sticky top-36 max-h-[calc(100dvh-10rem)] overflow-y-auto pb-6">
              <FilterPanel filters={filters} counts={counts} onToggle={toggle} />
            </div>
          </aside>

          <section aria-label="Prendas" className="flex min-w-0 flex-col gap-4">
            <div className="flex items-center gap-3 border-b border-line pb-3">
              <button
                type="button"
                onClick={() => setSheetOpen(true)}
                className="flex h-10 items-center gap-2 border border-ink px-3 text-sm font-semibold lg:hidden"
              >
                <SlidersHorizontal className="size-4" /> Filtros{filterCount > 0 && ` (${filterCount})`}
              </button>
              <p className="hidden text-sm text-muted sm:block" aria-live="polite">
                {pluralize(visible.length, "prenda", "prendas")}
              </p>
              <label className="ml-auto flex min-w-0 items-center gap-2 text-sm">
                <span className="text-muted max-sm:sr-only">Ordenar por</span>
                <select
                  value={filters.orden}
                  onChange={(event) => navigate({ ...filters, orden: event.target.value as SortKey })}
                  className="h-10 min-w-0 max-w-44 border border-line bg-paper px-2 text-sm focus:border-ink focus:outline-none sm:max-w-none"
                >
                  {SORT_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {SORT_LABELS[key]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <LaundryBar
              garments={garments}
              showing={filters.estado.includes("lavanderia")}
              onShow={() => toggle("estado", "lavanderia")}
              onWash={(ids) => washGarments(user.uid, ids)}
            />

            <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:px-0">
              {QUICK_FILTERS.map((quick) => {
                const active = (filters[quick.key] as ReadonlyArray<string>).includes(quick.value);
                return (
                  <button
                    key={`${quick.key}-${quick.value}`}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggle(quick.key, quick.value)}
                    className={cn(
                      "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                      active ? "border-ink bg-ink text-paper" : "border-line bg-surface hover:border-ink",
                    )}
                  >
                    {quick.label}
                  </button>
                );
              })}
            </div>

            {chips.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {chips.map((chip) => (
                  <button
                    key={`${chip.key}-${chip.value}`}
                    type="button"
                    onClick={() => navigate(chip.key === "q" ? clearFacet(filters, "q") : toggleFacet(filters, chip.key, chip.value))}
                    className="flex items-center gap-1.5 border border-line px-2.5 py-1 text-xs hover:border-ink"
                    aria-label={`Quitar filtro ${chip.label}`}
                  >
                    {chip.label}
                    <X className="size-3" />
                  </button>
                ))}
                <button type="button" onClick={() => navigate(clearAllFilters(filters))} className="px-1 text-xs font-semibold underline">
                  Limpiar todo
                </button>
              </div>
            )}

            {favoriteError && (
              <p role="alert" className="text-sm text-danger">
                {favoriteError}
              </p>
            )}

            {visible.length > 0 ? (
              // En el celular, 2 columnas; si solo hay una prenda, ocupa todo el ancho.
              <ul
                className={cn(
                  "grid gap-x-3 gap-y-7 sm:grid-cols-3 md:gap-x-5 xl:grid-cols-4",
                  visible.length === 1 ? "grid-cols-1" : "grid-cols-2",
                )}
              >
                {visible.map((garment) => (
                  <li key={garment.id}>
                    <GarmentCard
                      wide={visible.length === 1}
                      garment={garment}
                      today={today}
                      isTopWorn={garment.id === topWornId}
                      inTray={tray.has(garment.id)}
                      onToggleTray={() => tray.toggle(garment)}
                      onToggleFavorite={() => void toggleFavorite(garment)}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={SearchX}
                title="Nada coincide"
                action={
                  <Button variant="secondary" onClick={() => navigate(clearAllFilters(filters))} className="mt-2">
                    Limpiar filtros
                  </Button>
                }
              >
                No hay prendas con estos filtros. Prueba quitando alguno.
              </EmptyState>
            )}
          </section>
        </div>
      )}

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Filtros"
        footer={
          <div className="flex gap-3">
            <Button variant="secondary" onClick={() => navigate(clearAllFilters(filters))} disabled={filterCount === 0}>
              Limpiar
            </Button>
            <Button className="flex-1" onClick={() => setSheetOpen(false)}>
              Ver {pluralize(visible.length, "prenda", "prendas")}
            </Button>
          </div>
        }
      >
        <FilterPanel filters={filters} counts={counts} onToggle={toggle} />
      </Sheet>

      <Link
        href="/closet/nueva"
        aria-label="Agregar prendas"
        className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-4 z-20 flex size-14 items-center justify-center rounded-full bg-accent text-paper shadow-lg md:hidden"
      >
        <Plus className="size-7" />
      </Link>
    </div>
  );
}
