import { Sparkles } from "lucide-react";
import Image from "next/image";
import type { ReactNode } from "react";
import { ComboPreview, GarmentReviewDetails, GarmentReviewScreen, GarmentReviewTips } from "@/components/closet/garment-review-panel";
import { ReviewDetails, ReviewScreen, SectionTitle } from "@/components/outfit/review-panel";
import { cn } from "@/components/ui/cn";
import { FORMALITY_LABELS, GARMENT_TYPE_NAMES, OCCASION_LABELS, SEASON_LABELS, STYLE_LABELS } from "@/lib/schemas/enums";
import { PATTERN_LABELS } from "@/lib/schemas/garment";
import { OUTFIT_SLOT_LABELS } from "@/lib/schemas/outfit";
import type { Share, SharedGarment, SharedGarmentReview, SharedOutfit } from "@/lib/schemas/share";

/**
 * La página pública de un link compartido (componentes de servidor, sin JavaScript en el navegador).
 * Muestra solo lo que trae el link: fotos y ficha, sin precio, talla, estado ni usos, y el análisis del
 * estilista si se compartió.
 */

/** "2 dic 2026", en hora de la Ciudad de México. */
function formatSharedDate(date: Date | null): string | null {
  return date ? date.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Mexico_City" }) : null;
}

/** Breve descripción para la vista previa del link en WhatsApp y redes. */
export function describeShare(share: Share): string {
  if (share.kind === "garment") {
    const { garment } = share;
    const base = `${GARMENT_TYPE_NAMES[garment.type]} · ${FORMALITY_LABELS[garment.formality]}`;
    return garment.description ? `${base}. ${garment.description}`.slice(0, 200) : base;
  }
  const { outfit } = share;
  const kind = outfit.formality ? `Outfit ${FORMALITY_LABELS[outfit.formality].toLowerCase()}` : "Outfit";
  const names = outfit.pieces.map((piece) => piece.name).join(", ");
  return `${kind} con ${outfit.pieces.length === 1 ? "1 prenda" : `${outfit.pieces.length} prendas`}: ${names}`.slice(0, 200);
}

export function SharedItem({ share }: { share: Share }) {
  const date = formatSharedDate(share.updatedAt);
  return share.kind === "garment" ? (
    <SharedGarmentView title={share.title} garment={share.garment} date={date} />
  ) : (
    <SharedOutfitView title={share.title} outfit={share.outfit} date={date} />
  );
}

function SharedGarmentView({ title, garment, date }: { title: string; garment: SharedGarment; date: string | null }) {
  const [main, ...rest] = garment.photos;
  return (
    <article className="grid gap-6 md:grid-cols-2 md:gap-10">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="relative aspect-3/4 overflow-hidden bg-surface">
          <Image
            src={main.url}
            alt={title}
            fill
            unoptimized
            loading="eager"
            fetchPriority="high"
            sizes="(min-width: 768px) 45vw, 100vw"
            className="object-contain"
          />
        </div>
        {rest.length > 0 && (
          <ul className="grid grid-cols-5 gap-2">
            {rest.map((photo, index) => (
              <li key={photo.url}>
                <a
                  href={photo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Ver la foto ${index + 2} de ${title}`}
                  className="relative block aspect-3/4 overflow-hidden bg-surface"
                >
                  <Image src={photo.thumbUrl} alt="" fill unoptimized sizes="(min-width: 768px) 9vw, 20vw" className="object-cover" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Te compartieron esta prenda</p>
          <h1 className="mt-1 font-display text-2xl font-extrabold uppercase tracking-wide md:text-3xl">{title}</h1>
          <p className="mt-1 text-sm text-muted">
            {GARMENT_TYPE_NAMES[garment.type]} · {FORMALITY_LABELS[garment.formality]}
          </p>
        </div>

        <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-4 gap-y-2.5 border-y border-line py-4 text-sm">
          {garment.colors.length > 0 && (
            <Row label="Colores">
              <span className="flex flex-wrap gap-x-3 gap-y-1">
                {garment.colors.map((color, index) => (
                  <span key={`${color.hex}-${index}`} className="inline-flex items-center gap-1.5">
                    <span aria-hidden className="size-3.5 rounded-full border border-black/15" style={{ background: color.hex }} />
                    {color.name}
                  </span>
                ))}
              </span>
            </Row>
          )}
          <Row label="Estampado">{PATTERN_LABELS[garment.pattern]}</Row>
          <Row label="Temporada">{garment.seasons.length ? garment.seasons.map((season) => SEASON_LABELS[season]).join(" y ") : "Todo el año"}</Row>
          {garment.material && <Row label="Material">{garment.material}</Row>}
          {garment.brand && <Row label="Marca">{garment.brand}</Row>}
          {garment.occasions.length > 0 && <Row label="Ocasiones">{garment.occasions.map((occasion) => OCCASION_LABELS[occasion]).join(", ")}</Row>}
          {garment.styles.length > 0 && <Row label="Estilo">{garment.styles.map((style) => STYLE_LABELS[style]).join(", ")}</Row>}
        </dl>

        {garment.description && <p className="text-sm leading-relaxed text-ink/80">{garment.description}</p>}
        {garment.analysis && <SharedGarmentAnalysis review={garment.analysis} />}
        {date && <p className="text-xs text-muted">Compartida el {date}.</p>}
      </div>
    </article>
  );
}

/** El análisis del estilista de la prenda, igual que en la app, con los outfits que propuso con el clóset de quien la compartió. */
function SharedGarmentAnalysis({ review }: { review: SharedGarmentReview }) {
  return (
    <section aria-label="Análisis del estilista" className="flex flex-col border border-line">
      <GarmentReviewScreen review={review} />
      <div className="flex flex-col gap-4 p-4">
        <GarmentReviewDetails review={review} />
        {review.combos.length > 0 && (
          <div>
            <SectionTitle>Outfits con su clóset</SectionTitle>
            <ul className="mt-2 flex flex-col gap-3">
              {review.combos.map((combo, index) => (
                <li key={`${combo.title}-${index}`}>
                  <ComboPreview
                    title={combo.title}
                    reason={combo.reason}
                    grade={combo.rulesGrade}
                    ok={combo.rulesOk}
                    pieces={combo.pieces.map((piece, pieceIndex) => ({
                      key: `${pieceIndex}-${piece.photo.thumbUrl}`,
                      name: piece.name,
                      thumbUrl: piece.photo.thumbUrl,
                      main: piece.main,
                    }))}
                  />
                </li>
              ))}
            </ul>
          </div>
        )}
        <GarmentReviewTips tips={review.tips} />
        <p className="border-t border-line pt-3 text-[11px] text-muted">
          Lo analizó con IA el estilista de La Cabina para quien te la compartió, con su perfil y su clóset.
        </p>
      </div>
    </section>
  );
}

function SharedOutfitView({ title, outfit, date }: { title: string; outfit: SharedOutfit; date: string | null }) {
  const meta = [
    outfit.formality && FORMALITY_LABELS[outfit.formality],
    outfit.season && SEASON_LABELS[outfit.season],
    outfit.occasion && OCCASION_LABELS[outfit.occasion],
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <article className="grid gap-6 md:grid-cols-2 md:gap-10">
      <div className="min-w-0">
        {outfit.tryOn ? (
          <div className="relative aspect-3/4 overflow-hidden bg-surface">
            <Image
              src={outfit.tryOn.url}
              alt={`${title}, puesto`}
              fill
              unoptimized
              loading="eager"
              fetchPriority="high"
              sizes="(min-width: 768px) 45vw, 100vw"
              className="object-cover"
            />
            <span className="pointer-events-none absolute left-2 top-2 flex items-center gap-1 bg-accent px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-paper">
              <Sparkles className="size-3" /> Así se ve puesto
            </span>
          </div>
        ) : (
          <div className={cn("grid gap-1 bg-surface p-1", outfit.pieces.length > 1 ? "grid-cols-2" : "grid-cols-1")}>
            {outfit.pieces.map((piece, index) => (
              <div key={`${piece.slot}-${index}`} className="relative aspect-3/4 overflow-hidden bg-paper">
                <Image
                  src={piece.photo.thumbUrl}
                  alt=""
                  fill
                  unoptimized
                  loading={index < 4 ? "eager" : "lazy"}
                  sizes="(min-width: 768px) 22vw, 50vw"
                  className="object-cover"
                />
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Te compartieron este outfit</p>
          <h1 className="mt-1 font-display text-2xl font-extrabold uppercase tracking-wide md:text-3xl">{title}</h1>
          {meta && <p className="mt-1 text-sm text-muted">{meta}</p>}
        </div>

        <section aria-labelledby="prendas-compartidas" className="flex flex-col gap-2">
          <h2 id="prendas-compartidas" className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">
            Prendas ({outfit.pieces.length})
          </h2>
          <ul className="divide-y divide-line border-y border-line">
            {outfit.pieces.map((piece, index) => (
              <li key={`${piece.slot}-${index}`} className="flex items-center gap-3 py-2.5">
                <div className="relative h-16 w-12 shrink-0 overflow-hidden bg-surface">
                  <Image src={piece.photo.thumbUrl} alt="" fill unoptimized sizes="48px" className="object-cover" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{OUTFIT_SLOT_LABELS[piece.slot]}</p>
                  <p className="line-clamp-2 text-sm">{piece.name}</p>
                </div>
                <span className="shrink-0 text-[11px] uppercase tracking-wide text-muted">{GARMENT_TYPE_NAMES[piece.type]}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* El análisis del estilista, igual que en la app. */}
        {outfit.analysis && (
          <section aria-label="Análisis del estilista" className="flex flex-col border border-line">
            <ReviewScreen review={outfit.analysis} />
            <div className="flex flex-col gap-4 p-4">
              <ReviewDetails review={outfit.analysis} />
              <p className="border-t border-line pt-3 text-[11px] text-muted">Lo analizó con IA el estilista de La Cabina, para estas prendas.</p>
            </div>
          </section>
        )}

        {date && <p className="text-xs text-muted">Compartido el {date}.</p>}
      </div>
    </article>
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
