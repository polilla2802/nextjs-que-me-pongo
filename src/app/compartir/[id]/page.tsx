import { Link2Off, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Wordmark } from "@/components/brand/wordmark";
import { describeShare, SharedItem } from "@/components/share/shared-view";
import { EmptyState } from "@/components/ui/empty-state";
import { DetailSkeleton } from "@/components/ui/skeletons";
import { shareCover } from "@/lib/schemas/share";
import { getShare } from "@/lib/server/shares";

/**
 * Página pública de un link compartido: la ve cualquiera que tenga el link, sin iniciar sesión.
 * Está fuera de la sección privada (app). El encabezado y el pie se prerenderizan; la prenda o el outfit
 * se leen en cada visita (el id llega en la URL), detrás de <Suspense>.
 */
export async function generateMetadata({ params }: PageProps<"/compartir/[id]">): Promise<Metadata> {
  const { id } = await params;
  const result = await getShare(id);
  // Los links son privados: que ningún buscador los guarde.
  const robots = { index: false, follow: false };
  if (result.status !== "found") return { title: "Link no disponible", robots };

  const { share } = result;
  const title = share.kind === "garment" ? `Mira esta prenda: ${share.title}` : `Mira este outfit: ${share.title}`;
  const description = describeShare(share);
  // La miniatura (400 px): WhatsApp no muestra la vista previa si la imagen pesa mucho.
  const cover = shareCover(share);
  const images = cover ? [{ url: cover.thumbUrl, alt: share.title }] : undefined;
  return {
    title: share.title,
    description,
    robots,
    openGraph: { type: "website", siteName: "¿Qué me pongo?", locale: "es_MX", title, description, images },
    twitter: { card: cover ? "summary_large_image" : "summary", title, description, images: images?.map((image) => image.url) },
  };
}

export default function SharePage({ params }: PageProps<"/compartir/[id]">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4">
          <Link href="/" aria-label="¿Qué me pongo? Inicio">
            <Wordmark className="text-lg md:text-xl" />
          </Link>
          <span className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">Compartido</span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 md:py-10">
        <Suspense fallback={<DetailSkeleton />}>
          {params.then(({ id }) => (
            <SharedContent id={id} />
          ))}
        </Suspense>
      </main>

      <footer className="border-t border-line">
        <p className="mx-auto max-w-5xl px-4 py-5 text-xs text-muted">
          Compartido desde{" "}
          <Link href="/" className="font-semibold text-ink hover:underline">
            ¿Qué me pongo?
          </Link>
          , tu clóset como tienda y una cabina con IA que te dice qué ponerte.
        </p>
      </footer>
    </div>
  );
}

async function SharedContent({ id }: { id: string }) {
  const result = await getShare(id);
  if (result.status === "error") {
    return (
      <EmptyState icon={TriangleAlert} title="No se pudo cargar">
        Hubo un problema al abrir este link. Intenta de nuevo en un momento.
      </EmptyState>
    );
  }
  if (result.status === "missing") {
    return (
      <EmptyState icon={Link2Off} title="Este link ya no está disponible">
        Quien te lo mandó dejó de compartirlo o lo eliminó de su clóset.
      </EmptyState>
    );
  }
  return <SharedItem share={result.share} />;
}
