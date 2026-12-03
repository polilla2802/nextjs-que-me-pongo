import { CalendarDays, Check, Lightbulb } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { FeatureChips, OccasionChips, ReviewDescription, ReviewList, ScoreScreen } from "@/components/outfit/review-panel";
import { cn } from "@/components/ui/cn";
import { GradeBadge } from "@/components/ui/grade-badge";
import { formatGrade } from "@/lib/cabina/analysis";
import type { GarmentReviewContent } from "@/lib/schemas/garment-review";

/*
 * Cómo se ve el análisis del estilista de una prenda. Sin estado ni efectos, para mostrarlo igual en el detalle
 * de la prenda y en la página pública de un link compartido.
 */

type ScreenProps = {
  review: Pick<GarmentReviewContent, "grade" | "verdict" | "rulesGrade">;
  loading?: boolean;
  sweepKey?: string;
};

/** La pantalla del análisis de una prenda, con la calificación de las reglas. */
export function GarmentReviewScreen({ review, loading, sweepKey }: ScreenProps) {
  return (
    <ScoreScreen
      grade={review.grade}
      verdict={review.verdict}
      detail={<>Reglas {formatGrade(review.rulesGrade)}</>}
      loading={loading}
      sweepKey={sweepKey}
    />
  );
}

/** Descripción, por qué te queda, características, ocasiones y casos de uso (sus outfits y consejos van aparte). */
export function GarmentReviewDetails({ review }: { review: GarmentReviewContent }) {
  return (
    <>
      {review.description && <ReviewDescription text={review.description} />}
      <ReviewList title="Por qué te queda" items={review.whyItWorks} icon={Check} />
      <FeatureChips features={review.features} />
      <OccasionChips occasions={review.occasions} />
      <ReviewList title="Casos de uso" items={review.useCases} icon={CalendarDays} />
    </>
  );
}

/** Los consejos para sacarle provecho, después de sus outfits. */
export function GarmentReviewTips({ tips }: { tips: ReadonlyArray<string> }) {
  return <ReviewList title="Para sacarle provecho" items={tips} icon={Lightbulb} accent />;
}

/** Una prenda de un outfit propuesto: la analizada va marcada. Con `href`, la foto lleva a su detalle. */
export type ComboPiece = { key: string; name: string; thumbUrl: string; main: boolean; href?: string };

type ComboProps = {
  title: string;
  reason: string;
  /** La calificación de las reglas de moda (sin IA). */
  grade: number;
  ok?: boolean;
  pieces: ReadonlyArray<ComboPiece>;
  /** Lo que va debajo en la app: de dónde sale la calificación y los botones. */
  children?: ReactNode;
};

/** Un outfit que propuso el estilista con la prenda: sus fotos, su nombre, su calificación y por qué funciona. */
export function ComboPreview({ title, reason, grade, ok = true, pieces, children }: ComboProps) {
  return (
    <div className="flex flex-col gap-2 border border-line p-3">
      <div className="flex gap-1.5">
        {pieces.map((piece) => {
          const className = cn("relative h-16 w-12 shrink-0 overflow-hidden bg-surface", piece.main && "ring-2 ring-accent");
          const photo = <Image src={piece.thumbUrl} alt="" fill unoptimized sizes="48px" className="object-cover" />;
          return piece.href ? (
            <Link key={piece.key} href={piece.href} aria-label={piece.name} className={className}>
              {photo}
            </Link>
          ) : (
            <span key={piece.key} role="img" aria-label={piece.name} className={className}>
              {photo}
            </span>
          );
        })}
      </div>
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">{title}</p>
        <GradeBadge grade={grade} ok={ok} title="Calificación de las reglas de moda (sin IA)" />
      </div>
      {reason && <p className="text-sm text-ink/80">{reason}</p>}
      {children}
    </div>
  );
}
