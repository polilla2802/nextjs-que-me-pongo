"use client";

import { TriangleAlert } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { EmptyState } from "@/components/ui/empty-state";
import { PageSkeleton } from "@/components/ui/skeletons";
import { useProfile } from "@/lib/data/profile-context";

export const PROFILE_PATH = "/perfil";

/** Si el perfil no está completo, manda al onboarding de /perfil. */
export function OnboardingGuard({ children }: { children: ReactNode }) {
  const profile = useProfile();
  const pathname = usePathname();
  const router = useRouter();
  const mustOnboard = profile.status === "ready" && !profile.complete && pathname !== PROFILE_PATH;

  useEffect(() => {
    if (mustOnboard) router.replace(PROFILE_PATH);
  }, [mustOnboard, router]);

  if (profile.status === "error") {
    return (
      <EmptyState icon={TriangleAlert} title="Algo salió mal">
        {profile.message}
      </EmptyState>
    );
  }
  if (profile.status === "loading" || mustOnboard) return <PageSkeleton />;
  return children;
}
