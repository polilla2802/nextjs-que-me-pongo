import { Suspense, type ReactNode } from "react";
import { AuthGate } from "@/components/auth/auth-gate";
import { OnboardingGuard } from "@/components/profile/onboarding-guard";
import { BottomNav, BottomNavFallback } from "@/components/store/bottom-nav";
import { StoreHeader } from "@/components/store/store-header";
import { PageSkeleton } from "@/components/ui/skeletons";
import { ProfileProvider } from "@/lib/data/profile-context";

/**
 * Secciones privadas. El header y la barra inferior se prerenderizan;
 * el contenido del usuario se resuelve en el navegador detrás de <Suspense>.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <StoreHeader />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-28 pt-5 md:pb-12">
        <Suspense fallback={<PageSkeleton />}>
          <AuthGate>
            <ProfileProvider>
              <OnboardingGuard>{children}</OnboardingGuard>
            </ProfileProvider>
          </AuthGate>
        </Suspense>
      </main>
      <Suspense fallback={<BottomNavFallback />}>
        <BottomNav />
      </Suspense>
    </>
  );
}
