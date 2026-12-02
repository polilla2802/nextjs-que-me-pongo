import type { Metadata } from "next";
import { Suspense } from "react";
import { GarmentDetail } from "@/components/closet/garment-detail";
import { DetailSkeleton } from "@/components/ui/skeletons";

export const metadata: Metadata = { title: "Prenda" };

/**
 * Detalle de prenda. El id solo se conoce al abrirla (sin generateStaticParams):
 * se lee con useParams en el cliente, dentro de <Suspense>.
 */
export default function GarmentPage() {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <GarmentDetail />
    </Suspense>
  );
}
