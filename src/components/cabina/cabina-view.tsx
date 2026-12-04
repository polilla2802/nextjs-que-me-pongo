"use client";

import { Plus, Shirt, TriangleAlert, WashingMachine } from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { affineIdsByCategory, describeCabinaSearch } from "@/lib/cabina/affinity";
import { countCombinations, toAiCatalog, toAiProfile } from "@/lib/cabina/catalog";
import { describeAiError, requestOutfits } from "@/lib/client/ai-fetch";
import { useToday } from "@/lib/client/use-today";
import { useCabinaWeather } from "@/lib/client/use-weather";
import { isAvailable, laundryGarments } from "@/lib/closet/laundry";
import { useEmbeddings } from "@/lib/data/embeddings-context";
import { describeSaveError } from "@/lib/data/garments";
import { useGarments } from "@/lib/data/garments-context";
import { saveOutfit, saveOutfitReview, setOutfitWorn } from "@/lib/data/outfits";
import { saveCity } from "@/lib/data/profile";
import { useProfile } from "@/lib/data/profile-context";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import { pluralize } from "@/lib/format";
import type { OutfitsResponse } from "@/lib/schemas/api";
import { FORMALITY_LABELS, OCCASION_LABELS, SEASON_LABELS, type Formality, type Occasion, type Season } from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import { MAX_ACCESSORIES, outfitGarmentIds, outfitSignature, type OutfitReview, type SuggestedOutfit } from "@/lib/schemas/outfit";
import { bodyPhotoFor, getBodyPhotos } from "@/lib/schemas/profile";
import { useOutfitTray } from "@/lib/store/outfit-tray";
import { useTryOn } from "@/lib/store/try-on";
import { suggestSeason } from "@/lib/weather";
import { ControlPanel } from "./control-panel";
import { CrtScreen, type CrtPhase } from "./crt-screen";
import { OutfitResults, type CabinaRequest } from "./outfit-results";
import { WeatherCard } from "./weather-card";

const NO_GARMENTS: Garment[] = [];
/** Outfits ya vistos que se mandan para no repetirlos al pedir otra opción. */
const MAX_PREVIOUS = 9;

type Result = { generation: number; request: CabinaRequest; response: OutfitsResponse };

/** La Cabina: tablero, pantalla verde y outfits armados por la IA con la ropa de la persona. */
export function CabinaView() {
  const user = useCurrentUser();
  const garmentsState = useGarments();
  const profileState = useProfile();
  const tray = useOutfitTray();
  const tryOn = useTryOn();
  const today = useToday();
  const embeddings = useEmbeddings();

  const [formality, setFormality] = useState<Formality | null>(null);
  // null: la persona no ha tocado la temporada, así que la elige el clima (si lo hay).
  const [seasonChoice, setSeasonChoice] = useState<{ value: Season | null } | null>(null);
  const [occasion, setOccasion] = useState<Occasion | null>(null);
  const [notes, setNotes] = useState("");
  const [phase, setPhase] = useState<CrtPhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [active, setActive] = useState(0);
  const [locked, setLocked] = useState<string[]>([]);
  const [previous, setPrevious] = useState<string[][]>([]);
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [worn, setWorn] = useState<Set<string>>(() => new Set());
  // Análisis del estilista por firma del outfit: se guardan con el outfit al guardarlo.
  const [reviews, setReviews] = useState<Record<string, OutfitReview>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const generationRef = useRef(0);

  // Al volver a la página no debe quedar un aviso viejo.
  useLayoutEffect(() => () => setActionError(null), []);

  const garments = garmentsState.status === "ready" ? garmentsState.garments : NO_GARMENTS;
  const byId = useMemo(() => new Map(garments.map((garment) => [garment.id, garment])), [garments]);
  // Sin lo que está en la lavandería: la cabina viste con la ropa que se puede poner hoy.
  const combinations = useMemo(() => countCombinations(garments), [garments]);
  const laundry = useMemo(() => laundryGarments(garments), [garments]);
  const blockedByLaundry = combinations === 0 && laundry.length > 0 && countCombinations(garments, { includeLaundry: true }) > 0;
  const profile = profileState.status === "ready" ? profileState.profile : {};
  const city = profileState.status === "ready" ? (profileState.profile.city ?? null) : null;
  const weather = useCabinaWeather(city);
  const suggestedSeason = weather.day ? suggestSeason(weather.day) : null;
  const season = seasonChoice ? seasonChoice.value : suggestedSeason;
  const ready = garmentsState.status === "ready";
  const loading = phase === "loading";

  const status = useMemo(() => {
    if (garmentsState.status !== "ready") return "Cargando tu clóset…";
    if (combinations === 0) {
      return blockedByLaundry ? "Lo que falta está en la lavandería." : "Faltan prendas: necesito ropa de arriba y de abajo.";
    }
    if (loading) return "Escaneando… combinando tus prendas";
    if (phase === "error" && error) return `Error: ${error}`;
    if (phase === "done" && result) return `${pluralize(result.response.outfits.length, "outfit listo", "outfits listos")}. Elige una opción.`;
    if (!formality) return "Listo. Elige la formalidad y presiona ¡Vísteme!";
    const parts = [FORMALITY_LABELS[formality], season && SEASON_LABELS[season], occasion && OCCASION_LABELS[occasion]].filter(Boolean);
    return `${parts.join(" · ")}. Presiona ¡Vísteme!`;
  }, [garmentsState.status, combinations, blockedByLaundry, loading, phase, error, result, formality, season, occasion]);

  async function generate(again: boolean) {
    if (!formality || !ready || combinations === 0 || loading) return;
    setPhase("loading");
    setError(null);
    setActionError(null);
    const request: CabinaRequest = { formality, season, occasion };
    try {
      const affinity = await affineForRequest(request);
      const response = await requestOutfits({
        ...request,
        notes: notes.trim(),
        today,
        lockedIds: again ? locked.filter((id) => byId.has(id)) : [],
        avoidIds: [],
        previous: again ? previous : [],
        affinity,
        // Solo los números del clima: la ciudad y la ubicación no salen del navegador.
        weather: weather.day,
        profile: toAiProfile(profile, new Date()),
        catalog: toAiCatalog(garments),
      });
      generationRef.current += 1;
      const shown = response.outfits.map((outfit) => outfitGarmentIds(outfit.items));
      setResult({ generation: generationRef.current, request, response });
      setActive(0);
      setPrevious((list) => (again ? [...list, ...shown] : shown).slice(-MAX_PREVIOUS));
      if (!again) setLocked([]);
      setPhase("done");
    } catch (failure) {
      setError(describeAiError(failure));
      setPhase("error");
    }
  }

  /**
   * Antes de que Sonnet elija: las prendas más afines a la petición según su huella de estilo (FashionSigLIP).
   * Si aún no hay huellas o algo falla, La Cabina funciona igual sin esta pista.
   */
  async function affineForRequest(request: CabinaRequest): Promise<string[] | undefined> {
    if (embeddings.status === "unavailable" || embeddings.vectors.size < 3) return undefined;
    try {
      const { vector } = await embeddings.embedText(describeCabinaSearch(request, notes));
      // Sin lo archivado ni lo que está en la lavandería: La Cabina no lo usa.
      return affineIdsByCategory(vector, garments.filter(isAvailable), embeddings.vectors);
    } catch {
      return undefined;
    }
  }

  /** Candado: la prenda se queda en la siguiente opción (una por lugar; hasta 3 accesorios). */
  function toggleLock(garment: Garment) {
    setLocked((list) => {
      if (list.includes(garment.id)) return list.filter((id) => id !== garment.id);
      const sameSlot = list.filter((id) => byId.get(id)?.category === garment.category);
      const conflicts =
        garment.category === "accessory"
          ? sameSlot.slice(0, Math.max(0, sameSlot.length - (MAX_ACCESSORIES - 1)))
          : garment.category === "onepiece"
            ? list.filter((id) => ["top", "bottom", "onepiece"].includes(byId.get(id)?.category ?? ""))
            : garment.category === "top" || garment.category === "bottom"
              ? [...sameSlot, ...list.filter((id) => byId.get(id)?.category === "onepiece")]
              : sameSlot;
      return [...list.filter((id) => !conflicts.includes(id)), garment.id];
    });
  }

  function cabinaDetails(outfit: SuggestedOutfit) {
    const request = result?.request;
    return {
      formality: request?.formality ?? null,
      season: request?.season ?? null,
      occasion: request?.occasion ?? null,
      explanation: outfit.explanation,
      tips: outfit.tips,
    };
  }

  async function runAction(outfit: SuggestedOutfit, action: () => Promise<void>) {
    const signature = outfitSignature(outfit.items);
    setBusy(signature);
    setActionError(null);
    try {
      await action();
    } catch (failure) {
      setActionError(describeSaveError(failure));
    } finally {
      setBusy(null);
    }
  }

  function save(outfit: SuggestedOutfit) {
    const signature = outfitSignature(outfit.items);
    if (saved[signature]) return;
    void runAction(outfit, async () => {
      const id = await saveOutfit(user.uid, {
        title: outfit.title,
        items: outfit.items,
        cabina: cabinaDetails(outfit),
        analysis: reviews[signature] ?? null,
      });
      setSaved((map) => ({ ...map, [signature]: id }));
    });
  }

  /** Un análisis nuevo: se recuerda para cuando se guarde, o se guarda de una vez si el outfit ya estaba guardado. */
  function handleReview(outfit: SuggestedOutfit, review: OutfitReview) {
    const signature = outfitSignature(outfit.items);
    setReviews((map) => ({ ...map, [signature]: review }));
    const savedId = saved[signature];
    if (savedId) {
      saveOutfitReview(user.uid, savedId, review).catch(() => setActionError("El análisis salió, pero no se pudo guardar con el outfit."));
    }
  }

  /** "Lo usé hoy": si aún no estaba guardado, se guarda ya marcado; si sí, se marca o desmarca. */
  function toggleWorn(outfit: SuggestedOutfit) {
    const signature = outfitSignature(outfit.items);
    const wasWorn = worn.has(signature);
    void runAction(outfit, async () => {
      const savedId = saved[signature];
      if (savedId) {
        await setOutfitWorn(user.uid, { id: savedId, items: outfit.items }, today, !wasWorn, new Set(byId.keys()));
      } else {
        const id = await saveOutfit(user.uid, {
          title: outfit.title,
          items: outfit.items,
          cabina: cabinaDetails(outfit),
          analysis: reviews[signature] ?? null,
          wornToday: today,
        });
        setSaved((map) => ({ ...map, [signature]: id }));
      }
      setWorn((set) => {
        const next = new Set(set);
        if (wasWorn) next.delete(signature);
        else next.add(signature);
        return next;
      });
    });
  }

  function toTray(outfit: SuggestedOutfit) {
    tray.replace(outfit.items);
    tray.setOpen(true);
  }

  const hint = !ready
    ? null
    : combinations === 0
      ? blockedByLaundry
        ? "Lo que te falta para un outfit está en la lavandería."
        : "Sube prendas de arriba y de abajo para que la cabina te vista."
      : !formality
        ? "Primero elige qué tan formal (los botones de latón)."
        : "Cada intento cuesta entre 30 y 60 centavos. Usa las fichas de tus prendas, no las fotos.";

  const seasonNote =
    !seasonChoice && suggestedSeason
      ? `Por el clima, la temporada del tablero es ${SEASON_LABELS[suggestedSeason]}. Puedes cambiarla.`
      : null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-wide md:text-3xl">La Cabina</h1>
        <p className="mt-1 text-sm text-muted">Elige la ocasión, presiona ¡Vísteme! y la cabina arma tu outfit con tu propia ropa.</p>
      </div>

      {profileState.status === "ready" && (
        <WeatherCard weather={weather} city={city} onSaveCity={(next) => saveCity(user.uid, next)} seasonNote={seasonNote} />
      )}

      <section aria-label="Tablero de la cabina" className="cabina-room -mx-4 px-4 py-6 sm:mx-0 sm:px-6 lg:py-8">
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          <ControlPanel
            formality={formality}
            onFormality={setFormality}
            season={season}
            onSeason={(value) => setSeasonChoice({ value })}
            occasion={occasion}
            onOccasion={setOccasion}
            notes={notes}
            onNotes={setNotes}
            canGenerate={ready && combinations > 0 && formality != null}
            loading={loading}
            onGenerate={() => void generate(false)}
            hint={hint}
          />
          <CrtScreen profile={profile} phase={phase} status={status} combinations={combinations} />
        </div>
      </section>

      {ready && combinations > 0 && laundry.length > 0 && (
        <p className="-mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
          <WashingMachine aria-hidden className="size-4 shrink-0 text-laundry" />
          {pluralize(laundry.length, "prenda está", "prendas están")} en la lavandería: la cabina no{" "}
          {laundry.length === 1 ? "la" : "las"} usa.
          <Link href="/closet?estado=lavanderia" className="font-semibold text-ink underline underline-offset-2">
            Ver
          </Link>
        </p>
      )}

      {garmentsState.status === "error" && (
        <EmptyState icon={TriangleAlert} title="Algo salió mal">
          {garmentsState.message}
        </EmptyState>
      )}

      {ready && blockedByLaundry && (
        <EmptyState
          icon={WashingMachine}
          title="Tu ropa está en la lavandería"
          action={
            <Link href="/closet?estado=lavanderia" className={buttonClasses({ variant: "secondary", className: "mt-2" })}>
              Ver la lavandería
            </Link>
          }
        >
          Para armar un outfit hace falta algo de arriba y algo de abajo (o un vestido u overol), y lo que tienes está en la
          lavandería. Cuando esté limpio, márcalo como «Ya está limpia» en la prenda o usa «Lavé todo» en el clóset.
        </EmptyState>
      )}

      {ready && combinations === 0 && !blockedByLaundry && (
        <EmptyState
          icon={Shirt}
          title="La cabina necesita tu ropa"
          action={
            <Link href="/closet/nueva" className={buttonClasses({ variant: "accent", className: "mt-2" })}>
              <Plus className="size-4" /> Agregar prendas
            </Link>
          }
        >
          Sube al menos una prenda de arriba y una de abajo (o un vestido u overol). Con calzado los outfits quedan completos.
        </EmptyState>
      )}

      {phase === "error" && error && (
        <p role="alert" className="flex items-start gap-2 border border-danger/40 bg-danger/5 p-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" /> {error}
        </p>
      )}

      {actionError && (
        <p role="alert" className="text-sm text-danger">
          {actionError}
        </p>
      )}

      {result && (
        <OutfitResults
          response={result.response}
          generation={result.generation}
          request={result.request}
          active={active}
          onActive={setActive}
          byId={byId}
          locked={locked}
          onToggleLock={toggleLock}
          saved={saved}
          worn={worn}
          reviews={reviews}
          onReview={handleReview}
          busy={busy}
          onSave={save}
          onToggleWorn={toggleWorn}
          onTray={toTray}
          onTryOn={(outfit) => {
            const outfitId = saved[outfitSignature(outfit.items)];
            if (outfitId) {
              tryOn.open({ outfitId, items: outfit.items, formality: result.request.formality, title: outfit.title, source: "cabina" });
            }
          }}
          onRegenerate={() => void generate(true)}
          loading={loading}
          tryOnPhoto={bodyPhotoFor(getBodyPhotos(profile), result.request.formality)}
        />
      )}
    </div>
  );
}
