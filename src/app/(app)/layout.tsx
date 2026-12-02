import { Suspense, type ReactNode } from "react";
import { AuthGate } from "@/components/auth/auth-gate";
import { OutfitTrayDrawer } from "@/components/outfit/outfit-tray-drawer";
import { OnboardingGuard } from "@/components/profile/onboarding-guard";
import { BottomNav, BottomNavFallback } from "@/components/store/bottom-nav";
import { StoreHeader } from "@/components/store/store-header";
import { TryOnBooth } from "@/components/tryon/try-on-booth";
import { PageSkeleton } from "@/components/ui/skeletons";
import { EmbeddingsProvider } from "@/lib/data/embeddings-context";
import { GarmentsProvider } from "@/lib/data/garments-context";
import { ProfileProvider } from "@/lib/data/profile-context";
import { OutfitTrayProvider } from "@/lib/store/outfit-tray";
import { TryOnProvider } from "@/lib/store/try-on";

/**
 * Secciones privadas. El header y la barra inferior se prerenderizan;
 * el contenido del usuario se resuelve en el navegador detrás de <Suspense>.
 * Las prendas, la charola y la cabina de prueba envuelven también al header
 * (contadores y botón de la charola). Los cajones modales (charola y cabina de prueba)
 * se dibujan dentro del perfil: usan las fotos de cuerpo completo y los colores que te gustan.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <GarmentsProvider>
      <OutfitTrayProvider>
        <TryOnProvider>
          <StoreHeader />
          {/* Abajo deja espacio para la barra de secciones (celular y tablet). */}
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-28 pt-5 lg:pb-12">
            <Suspense fallback={<PageSkeleton />}>
              <AuthGate>
                <ProfileProvider>
                  {/* Huellas de estilo (FashionSigLIP): se calculan solas en segundo plano. */}
                  <EmbeddingsProvider>
                    <OnboardingGuard>{children}</OnboardingGuard>
                    <OutfitTrayDrawer />
                    <TryOnBooth />
                  </EmbeddingsProvider>
                </ProfileProvider>
              </AuthGate>
            </Suspense>
          </main>
          <Suspense fallback={<BottomNavFallback />}>
            <BottomNav />
          </Suspense>
        </TryOnProvider>
      </OutfitTrayProvider>
    </GarmentsProvider>
  );
}
