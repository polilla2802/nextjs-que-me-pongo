"use client";

import { ShoppingBag, Sparkles, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { inferFormality } from "@/lib/cabina/analysis";
import { useToday } from "@/lib/client/use-today";
import { useGarments } from "@/lib/data/garments-context";
import { saveOutfit } from "@/lib/data/outfits";
import { useAuth } from "@/lib/firebase/auth-context";
import { GARMENT_CATEGORY_LABELS, type Formality, type GarmentCategory, type Occasion, type Season } from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import {
  defaultOutfitTitle,
  OUTFIT_SLOT_LABELS,
  OUTFIT_SLOTS,
  outfitTitleSchema,
  reviewMatches,
  type OutfitReview,
  type OutfitSlot,
} from "@/lib/schemas/outfit";
import { useOutfitTray } from "@/lib/store/outfit-tray";
import { useTryOn } from "@/lib/store/try-on";
import { OutfitAnalysis } from "./outfit-analysis";

type Row = { slot: OutfitSlot | "accessory"; id: string };
type SaveResult = {
  kind: "saved" | "error";
  text: string;
  signature: string;
  outfitId?: string;
  title?: string;
  formality?: Formality;
};

const NO_GARMENTS: ReadonlyMap<string, Garment> = new Map();

/** Lo básico que le falta al outfit, con atajo a esa sección del clóset. */
function missingPieces(items: ReturnType<typeof useOutfitTray>["items"]): GarmentCategory[] {
  const missing: GarmentCategory[] = [];
  if (!items.onepiece) {
    if (!items.top) missing.push("top");
    if (!items.bottom) missing.push("bottom");
  }
  if (!items.footwear) missing.push("footwear");
  return missing;
}

/**
 * Cajón de la charola: las prendas elegidas, lo que falta, "Analizar mi outfit" y "Guardar outfit".
 * Se dibuja en el layout dentro del perfil: la calificación usa los colores que te gustan y los que evitas.
 */
export function OutfitTrayDrawer() {
  const tray = useOutfitTray();
  const garments = useGarments();
  const { user } = useAuth();
  const tryOn = useTryOn();
  const today = useToday();
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<SaveResult | null>(null);
  // Para qué se analiza y se guarda el outfit; null = la formalidad que sugieren sus prendas.
  const [formality, setFormality] = useState<Formality | null>(null);
  const [season, setSeason] = useState<Season | null>(null);
  const [occasion, setOccasion] = useState<Occasion | null>(null);
  // El último análisis del estilista: se guarda con el outfit si sigue correspondiendo a la charola.
  const [review, setReview] = useState<OutfitReview | null>(null);

  const byId = garments.status === "ready" ? garments.byId : NO_GARMENTS;
  const rows: Row[] = [
    ...OUTFIT_SLOTS.flatMap((slot) => (tray.items[slot] ? [{ slot, id: tray.items[slot] }] : [])),
    ...tray.items.accessories.map((id) => ({ slot: "accessory" as const, id })),
  ];
  const signature = tray.ids.join(",");
  // El aviso de "guardado" solo aplica mientras la charola no cambie.
  const visibleResult = result?.signature === signature ? result : null;
  const missing = rows.length ? missingPieces(tray.items) : [];
  const close = () => tray.setOpen(false);

  function resetOccasion() {
    setFormality(null);
    setSeason(null);
    setOccasion(null);
    setReview(null);
  }

  async function save() {
    if (!user || !rows.length) return;
    const parsed = outfitTitleSchema.safeParse(title);
    if (!parsed.success) {
      setResult({ kind: "error", text: parsed.error.issues[0]?.message ?? "Revisa el nombre.", signature });
      return;
    }
    setSaving(true);
    try {
      const savedTitle = parsed.data || defaultOutfitTitle(today);
      const savedFormality = formality ?? inferFormality(tray.items, byId);
      const outfitId = await saveOutfit(user.uid, {
        title: savedTitle,
        items: tray.items,
        formality: savedFormality,
        season,
        occasion,
        analysis: review && reviewMatches(review, tray.items, savedFormality, season, occasion) ? review : null,
      });
      setTitle("");
      setResult({ kind: "saved", text: "Outfit guardado.", signature, outfitId, title: savedTitle, formality: savedFormality });
    } catch {
      setResult({ kind: "error", text: "No se pudo guardar el outfit. Revisa tu conexión.", signature });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open={tray.open}
      onClose={close}
      label="Charola del outfit"
      title={
        <>
          Charola del outfit <span className="text-muted">({rows.length})</span>
        </>
      }
      footer={
        rows.length > 0 && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
            className="flex flex-col gap-3"
          >
            <TextField label="Nombre del outfit" optional value={title} onChange={setTitle} placeholder={defaultOutfitTitle(today)} maxLength={60} />
            <div className="flex gap-3">
              <Button
                variant="secondary"
                onClick={() => {
                  tray.clear();
                  resetOccasion();
                }}
                disabled={saving}
              >
                Vaciar
              </Button>
              <Button type="submit" className="flex-1" disabled={saving}>
                {saving ? "Guardando…" : "Guardar outfit"}
              </Button>
            </div>
            {visibleResult && (
              <p role={visibleResult.kind === "error" ? "alert" : "status"} className={visibleResult.kind === "error" ? "text-sm text-danger" : "text-sm text-success"}>
                {visibleResult.text}{" "}
                {visibleResult.kind === "saved" && visibleResult.outfitId && (
                  <Link href={`/outfits/${visibleResult.outfitId}`} onClick={close} className="font-semibold underline">
                    Ver el outfit
                  </Link>
                )}
              </p>
            )}
            {/* Solo se prueba un outfit guardado: la imagen que genere la IA queda ligada a él. */}
            <Button
              variant="accent"
              onClick={() => {
                if (visibleResult?.kind !== "saved" || !visibleResult.outfitId) return;
                close();
                tryOn.open({
                  outfitId: visibleResult.outfitId,
                  items: tray.items,
                  formality: visibleResult.formality ?? null,
                  title: visibleResult.title ?? defaultOutfitTitle(today),
                  source: "charola",
                });
              }}
              disabled={saving || visibleResult?.kind !== "saved"}
            >
              <Sparkles className="size-4" /> Probármelo
            </Button>
            {visibleResult?.kind !== "saved" && (
              <p className="text-xs text-muted">Guarda el outfit para probártelo: así la imagen queda guardada con él.</p>
            )}
          </form>
        )
      }
    >
      {rows.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-12 text-center">
          <ShoppingBag aria-hidden className="size-10 text-muted" strokeWidth={1.4} />
          <p className="font-semibold">Tu charola está vacía</p>
          <p className="max-w-xs text-sm text-muted">Agrega prendas con el botón + de cada tarjeta para armar un outfit.</p>
          <Link href="/closet" onClick={close} className="mt-1 text-sm font-semibold underline">
            Ir a mi clóset
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <ul className="divide-y divide-line">
            {rows.map(({ slot, id }) => {
              const garment = byId.get(id);
              return (
                <li key={id} className="flex items-center gap-3 py-3">
                  <div className="relative h-20 w-15 shrink-0 overflow-hidden bg-surface">
                    {garment ? (
                      <Image src={garment.photos[0].thumbUrl} alt="" fill unoptimized sizes="60px" className="object-cover" />
                    ) : (
                      <span className="skeleton absolute inset-0" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{OUTFIT_SLOT_LABELS[slot]}</p>
                    {garment ? (
                      <Link href={`/closet/${id}`} onClick={close} className="line-clamp-2 text-sm hover:underline">
                        {garment.name}
                      </Link>
                    ) : (
                      <span className="skeleton mt-1 block h-4 w-32" />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      tray.remove(id);
                      if (rows.length === 1) resetOccasion();
                    }}
                    aria-label={`Quitar ${garment?.name ?? "prenda"} de la charola`}
                    className="p-2 hover:bg-surface"
                  >
                    <X className="size-4" />
                  </button>
                </li>
              );
            })}
          </ul>
          {missing.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted">Te falta:</span>
              {missing.map((category) => (
                <Link
                  key={category}
                  href={`/closet?categoria=${category}`}
                  onClick={close}
                  className="border border-line px-2.5 py-1 text-xs hover:border-ink"
                >
                  {GARMENT_CATEGORY_LABELS[category]}
                </Link>
              ))}
            </div>
          )}
          <OutfitAnalysis
            items={tray.items}
            formality={formality}
            season={season}
            occasion={occasion}
            onFormalityChange={setFormality}
            onSeasonChange={setSeason}
            onOccasionChange={setOccasion}
            review={review}
            onReview={setReview}
          />
        </div>
      )}
    </Sheet>
  );
}
