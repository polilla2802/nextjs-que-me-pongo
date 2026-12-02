import type { Metadata } from "next";
import { Suspense } from "react";
import { OutfitDetail } from "@/components/outfit/outfit-detail";
import { DetailSkeleton } from "@/components/ui/skeletons";

export const metadata: Metadata = { title: "Outfit" };

/**
 * Vista individual de un outfit guardado. El id solo se conoce al abrirlo (sin generateStaticParams):
 * se lee con useParams en el cliente, dentro de <Suspense>.
 */
export default function OutfitPage() {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <OutfitDetail />
    </Suspense>
  );
}
