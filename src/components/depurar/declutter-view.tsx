"use client";

import { ExternalLink, Heart, Loader2, Recycle, RotateCcw, ShoppingBag, Sparkles, TriangleAlert } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { toAiProfile, toCatalogKeeping } from "@/lib/cabina/catalog";
import { describeAiError, requestDeclutter } from "@/lib/client/ai-fetch";
import { useDeclutterStore } from "@/lib/client/declutter-storage";
import { useToday } from "@/lib/client/use-today";
import {
  analyzeDeclutter,
  candidatesForStylist,
  describeSignal,
  goalFromReplacements,
  MAX_DECLUTTER_CANDIDATES,
  SIGNAL_LABELS,
  type DeclutterCandidate,
} from "@/lib/closet/declutter";
import { describeSaveError, setGarmentRetired } from "@/lib/data/garments";
import { useGarments } from "@/lib/data/garments-context";
import { useSavedOutfits } from "@/lib/data/outfits";
import { useProfile } from "@/lib/data/profile-context";
import { formatShortDate, localDateKey } from "@/lib/dates";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import { formatApproxMXN, pluralize } from "@/lib/format";
import { isWornOut } from "@/lib/schemas/condition";
import type { DeclutterReplacement, DeclutterVerdict } from "@/lib/schemas/declutter";
import { GARMENT_TYPE_NAMES, type ClothingLine } from "@/lib/schemas/enums";
import { RETIRE_DESTINATION_INFO, RETIRE_DESTINATIONS, type Garment, type RetireDestination } from "@/lib/schemas/garment";
import type { ProfileDraft } from "@/lib/schemas/profile";
import { GOAL_MAX_LENGTH } from "@/lib/schemas/shopping";
import { buildSheinSearchUrl } from "@/lib/shein";

const NO_GARMENTS: Garment[] = [];

/**
 * Depurar el clóset: las reglas (gratis) marcan qué prendas revisar; el estilista (Claude) opina a dónde va cada una y
 * con qué reemplazarla; tú decides. Una prenda depurada sale del clóset, pero se puede regresar.
 */
export function DeclutterView() {
  const user = useCurrentUser();
  const garmentsState = useGarments();
  const profileState = useProfile();
  const outfitsState = useSavedOutfits(user.uid);
  const today = useToday();
  const store = useDeclutterStore(user.uid);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ id: string; message: string } | null>(null);

  const garments = garmentsState.status === "ready" ? garmentsState.garments : NO_GARMENTS;
  const byId = useMemo(() => new Map(garments.map((garment) => [garment.id, garment])), [garments]);
  const profile = useMemo<ProfileDraft>(() => (profileState.status === "ready" ? profileState.profile : {}), [profileState]);
  const outfits = useMemo(() => (outfitsState.status === "ready" ? outfitsState.outfits : []), [outfitsState]);
  const ready = garmentsState.status === "ready" && profileState.status === "ready" && outfitsState.status === "ready" && today !== "";

  const analysis = useMemo(
    () =>
      ready
        ? analyzeDeclutter(garments, {
            today,
            avoidColors: profile.avoidColors ?? [],
            favoriteColors: profile.favoriteColors ?? [],
            outfits,
            kept: store.kept,
          })
        : null,
    [ready, garments, today, profile, outfits, store.kept],
  );
  const nameOf = (id: string) => byId.get(id)?.name ?? "otra prenda";
  const verdicts = useMemo(
    () => new Map((store.report?.response.items ?? []).map((item) => [item.garmentId, item])),
    [store.report],
  );
  const retired = useMemo(
    () => garments.filter((garment) => garment.retired).sort((a, b) => (a.retired!.date < b.retired!.date ? 1 : -1)),
    [garments],
  );
  const clothingLine = profile.clothingLine ?? null;

  // Lo que conviene comprar: los reemplazos de lo que el estilista sugirió depurar (si sigue pendiente o ya se depuró)
  // y los huecos que vio en el clóset.
  const replacements = useMemo(() => {
    const report = store.report?.response;
    if (!report) return [];
    const list: DeclutterReplacement[] = [];
    for (const item of report.items) {
      const garment = byId.get(item.garmentId);
      if (item.verdict !== "depurar" || !item.replacement || !garment) continue;
      const pending = analysis?.candidates.some((candidate) => candidate.garmentId === item.garmentId);
      if (pending || garment.retired) list.push(item.replacement);
    }
    return [...list, ...report.gaps];
  }, [store.report, byId, analysis]);

  async function askStylist() {
    if (!analysis?.candidates.length || loading) return;
    setLoading(true);
    setError(null);
    try {
      const candidates = candidatesForStylist(analysis, { today, nameOf });
      const response = await requestDeclutter({
        today,
        profile: toAiProfile(profile, new Date()),
        catalog: toCatalogKeeping(
          garments.filter((garment) => !garment.retired),
          candidates.map((candidate) => candidate.id),
        ),
        candidates,
      });
      store.saveReport({ createdAt: new Date().toISOString(), response });
    } catch (failure) {
      setError(describeAiError(failure));
    } finally {
      setLoading(false);
    }
  }

  async function run(id: string, action: () => Promise<void> | void) {
    setBusy(id);
    setActionError(null);
    try {
      await action();
    } catch (failure) {
      setActionError({ id, message: describeSaveError(failure) });
    } finally {
      setBusy(null);
    }
  }

  if (garmentsState.status === "error") {
    return <EmptyState icon={TriangleAlert} title="No se pudo cargar tu clóset">{garmentsState.message}</EmptyState>;
  }

  const reportDate = store.report ? localDateKey(new Date(store.report.createdAt)) : null;
  const shownCandidates = analysis?.candidates ?? [];
  const reviewedByStylist = shownCandidates.filter((candidate) => verdicts.has(candidate.garmentId)).length;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-wide md:text-3xl">Depurar tu clóset</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          Te digo qué prendas ya no te aportan (están gastadas, no las usas, no combinan con lo demás o tienes otra casi
          igual), a dónde pueden ir y con qué reemplazarlas en SHEIN. Tú decides: lo que depuras sale de tu clóset, y lo
          puedes regresar cuando quieras.
        </p>
      </div>

      {!analysis ? (
        <div role="status" className="flex items-center gap-2 text-sm text-muted">
          <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> Revisando tu clóset…
        </div>
      ) : (
        <>
          <section aria-label="Resumen" className="flex flex-col gap-3 border border-line p-4 md:flex-row md:items-center md:justify-between">
            <div className="text-sm">
              <p className="font-semibold">
                Revisé {pluralize(analysis.reviewed, "prenda", "prendas")}:{" "}
                {analysis.candidates.length
                  ? `${pluralize(analysis.candidates.length, "vale la pena revisar", "valen la pena revisar")}.`
                  : "todo se ve bien."}
              </p>
              {!analysis.tracksWear && (
                <p className="mt-1 text-xs text-muted">
                  No has marcado qué te pones en los últimos dos meses, así que no juzgo por uso. Marca «Lo usé hoy» en tus
                  prendas u outfits para que la depuración sepa qué no te pones.
                </p>
              )}
              {store.report && reportDate && (
                <p className="mt-1 text-xs text-muted">
                  El estilista revisó tu clóset el {formatShortDate(reportDate)}
                  {store.report.response.estimatedUSD != null ? ` (costó ${formatApproxMXN(store.report.response.estimatedUSD)})` : ""}.
                  {reviewedByStylist < shownCandidates.length ? " Hay prendas nuevas por revisar." : ""}
                </p>
              )}
            </div>
            {analysis.candidates.length > 0 && (
              <Button variant="accent" onClick={() => void askStylist()} disabled={loading} className="shrink-0">
                {loading ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <Sparkles className="size-4" />}
                {loading ? "El estilista está revisando…" : store.report ? "Volver a preguntar al estilista" : "Pedir opinión al estilista"}
              </Button>
            )}
          </section>
          {analysis.candidates.length > MAX_DECLUTTER_CANDIDATES && (
            <p className="-mt-4 text-xs text-muted">
              El estilista revisa las {MAX_DECLUTTER_CANDIDATES} más claras cada vez; depura o conserva algunas y vuelve a
              preguntarle por las demás.
            </p>
          )}
          {error && (
            <p role="alert" className="-mt-3 flex items-center gap-2 text-sm text-danger">
              <TriangleAlert aria-hidden className="size-4 shrink-0" /> {error}
            </p>
          )}

          {store.report?.response.summary && (
            <p className="border-l-4 border-accent bg-surface px-4 py-3 text-sm">
              <span className="font-semibold">El estilista: </span>
              {store.report.response.summary}
            </p>
          )}

          {analysis.candidates.length === 0 ? (
            <EmptyState icon={Recycle} title="Tu clóset está en orden">
              No encontré prendas gastadas, olvidadas, repetidas o que no combinen con lo demás.
            </EmptyState>
          ) : (
            <ul className="grid gap-4 lg:grid-cols-2">
              {analysis.candidates.map((candidate) => {
                const garment = byId.get(candidate.garmentId);
                if (!garment) return null;
                return (
                  <li key={candidate.garmentId}>
                    <CandidateCard
                      garment={garment}
                      candidate={candidate}
                      verdict={verdicts.get(candidate.garmentId) ?? null}
                      today={today}
                      nameOf={nameOf}
                      clothingLine={clothingLine}
                      busy={busy === candidate.garmentId}
                      error={actionError?.id === candidate.garmentId ? actionError.message : null}
                      onRetire={(destination) =>
                        void run(candidate.garmentId, () => setGarmentRetired(user.uid, garment.id, { destination, date: today }))
                      }
                      onKeep={() => void run(candidate.garmentId, () => store.keep(garment.id, today))}
                    />
                  </li>
                );
              })}
            </ul>
          )}

          {replacements.length > 0 && (
            <ReplacementsPanel replacements={replacements} clothingLine={clothingLine} />
          )}
        </>
      )}

      {retired.length > 0 && (
        <section aria-labelledby="depuradas" className="flex flex-col gap-3">
          <h2 id="depuradas" className="font-display text-lg font-extrabold uppercase tracking-wide">
            Ya depuradas ({retired.length})
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {retired.map((garment) => (
              <li key={garment.id} className="flex items-center gap-3 border border-line p-2">
                <Thumb garment={garment} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-1 text-sm">{garment.name}</p>
                  <p className="text-xs text-muted">
                    {RETIRE_DESTINATION_INFO[garment.retired!.destination].done} · {formatShortDate(garment.retired!.date)}
                  </p>
                  {actionError?.id === garment.id && <p className="text-xs text-danger">{actionError.message}</p>}
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === garment.id}
                  onClick={() => void run(garment.id, () => setGarmentRetired(user.uid, garment.id, null))}
                >
                  <RotateCcw className="size-3.5" /> Regresar
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Thumb({ garment, size }: { garment: Garment; size: "sm" | "md" }) {
  const photo = garment.photos[0];
  return (
    <Link
      href={`/closet/${garment.id}`}
      aria-label={`Ver ${garment.name}`}
      className={cn("relative shrink-0 overflow-hidden bg-surface", size === "sm" ? "h-16 w-12" : "h-36 w-27")}
    >
      {photo && <Image src={photo.thumbUrl} alt="" fill unoptimized sizes={size === "sm" ? "48px" : "108px"} className="object-cover" />}
    </Link>
  );
}

function CandidateCard({
  garment,
  candidate,
  verdict,
  today,
  nameOf,
  clothingLine,
  busy,
  error,
  onRetire,
  onKeep,
}: {
  garment: Garment;
  candidate: DeclutterCandidate;
  verdict: DeclutterVerdict | null;
  today: string;
  nameOf: (id: string) => string;
  clothingLine: ClothingLine | null;
  busy: boolean;
  error: string | null;
  onRetire: (destination: RetireDestination) => void;
  onKeep: () => void;
}) {
  const suggested = verdict?.destination ?? (isWornOut(garment) ? "reciclar" : "donar");
  const [destination, setDestination] = useState<RetireDestination>(suggested);
  const [touched, setTouched] = useState(false);
  const chosen = touched ? destination : suggested;
  const keep = verdict?.verdict === "conservar";

  return (
    <article className="flex h-full flex-col gap-3 border border-line p-3">
      <div className="flex gap-3">
        <Thumb garment={garment} size="md" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div>
            <Link href={`/closet/${garment.id}`} className="line-clamp-2 text-sm font-semibold leading-snug hover:underline">
              {garment.name}
            </Link>
            <p className="text-xs text-muted">{GARMENT_TYPE_NAMES[garment.type]}</p>
          </div>
          <div className="flex flex-wrap gap-1">
            {candidate.signals.map((signal) => (
              <span key={signal.kind} className="bg-ink px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-paper">
                {SIGNAL_LABELS[signal.kind]}
              </span>
            ))}
          </div>
          <ul className="flex flex-col gap-0.5 text-xs">
            {candidate.signals.map((signal) => (
              <li key={signal.kind}>{describeSignal(signal, { today, nameOf })}.</li>
            ))}
            {candidate.protections.map((text) => (
              <li key={text} className="flex items-center gap-1 text-muted">
                <Heart aria-hidden className="size-3 shrink-0" /> {text}.
              </li>
            ))}
          </ul>
        </div>
      </div>

      {verdict && (
        <div className={cn("flex flex-col gap-2 border-l-4 px-3 py-2 text-sm", keep ? "border-success bg-success/5" : "border-accent bg-accent/5")}>
          <p>
            <span className="font-semibold">
              {keep ? "El estilista: consérvala." : `El estilista: ${RETIRE_DESTINATION_INFO[verdict.destination ?? "donar"].done.toLowerCase()}.`}
            </span>{" "}
            {verdict.reason}
          </p>
          {verdict.replacement && (
            <div className="flex flex-col gap-1.5 border-t border-line pt-2">
              <p className="text-xs">
                <span className="font-semibold">Reemplázala con: {verdict.replacement.name}.</span> {verdict.replacement.why}
              </p>
              <a
                href={buildSheinSearchUrl(verdict.replacement.searchQuery || verdict.replacement.name, clothingLine)}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClasses({ size: "sm", variant: "secondary", className: "self-start" })}
              >
                Buscar en SHEIN <ExternalLink aria-hidden className="size-3.5" />
                <span className="sr-only">(se abre en otra pestaña)</span>
              </a>
            </div>
          )}
        </div>
      )}

      <div className="mt-auto flex flex-col gap-2">
        <div role="radiogroup" aria-label={`A dónde va ${garment.name}`} className="grid grid-cols-4 gap-1">
          {RETIRE_DESTINATIONS.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={chosen === value}
              title={RETIRE_DESTINATION_INFO[value].hint}
              onClick={() => {
                setTouched(true);
                setDestination(value);
              }}
              className={cn(
                "border px-1 py-1.5 text-xs transition-colors",
                chosen === value ? "border-ink bg-ink text-paper" : "border-line hover:border-ink",
              )}
            >
              {RETIRE_DESTINATION_INFO[value].label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {/* El botón destacado sigue la opinión del estilista. */}
          <Button size="sm" variant={keep ? "secondary" : "primary"} onClick={() => onRetire(chosen)} disabled={busy}>
            {busy ? <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" /> : <Recycle className="size-3.5" />}
            Depurar
          </Button>
          <Button size="sm" variant={keep ? "primary" : "secondary"} onClick={onKeep} disabled={busy}>
            Conservar
          </Button>
        </div>
        {error && <p className="text-xs text-danger">{error}</p>}
      </div>
    </article>
  );
}

function ReplacementsPanel({ replacements, clothingLine }: { replacements: DeclutterReplacement[]; clothingLine: ClothingLine | null }) {
  const goal = goalFromReplacements(
    replacements.map((item) => item.name),
    GOAL_MAX_LENGTH,
  );
  return (
    <section aria-labelledby="reemplazos" className="flex flex-col gap-3 border border-line p-4">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 id="reemplazos" className="font-display text-lg font-extrabold uppercase tracking-wide">
            Para reemplazarlas
          </h2>
          <p className="text-sm text-muted">Lo que el estilista te recomienda comprar en lugar de lo que depuras.</p>
        </div>
        {goal && (
          <Link href={`/shein?buscar=${encodeURIComponent(goal)}`} className={buttonClasses({ variant: "accent", className: "shrink-0" })}>
            <ShoppingBag className="size-4" /> Armar lista en SHEIN
          </Link>
        )}
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {replacements.map((item) => (
          <li key={item.name} className="flex items-start justify-between gap-3 border-t border-line pt-2 text-sm">
            <div className="min-w-0">
              <p className="font-semibold">{item.name}</p>
              <p className="text-xs text-muted">{item.why}</p>
            </div>
            <a
              href={buildSheinSearchUrl(item.searchQuery || item.name, clothingLine)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Buscar ${item.name} en SHEIN (se abre en otra pestaña)`}
              className="flex shrink-0 items-center gap-1 text-xs font-semibold hover:underline"
            >
              SHEIN <ExternalLink aria-hidden className="size-3" />
            </a>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">«Armar lista en SHEIN» le pasa esta lista al asesor de compras, que agrega tu talla y el precio estimado.</p>
    </section>
  );
}
