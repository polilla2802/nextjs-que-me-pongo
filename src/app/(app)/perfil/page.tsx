import type { Metadata } from "next";
import { BodyPhotoCard } from "@/components/profile/body-photo-card";
import { CityCard } from "@/components/profile/city-card";
import { ProfileWizard } from "@/components/profile/profile-wizard";

export const metadata: Metadata = { title: "Mi perfil" };

export default function ProfilePage() {
  return (
    <div className="flex flex-col gap-10">
      <ProfileWizard />
      {/* Aparecen cuando el perfil ya está completo (después del onboarding). */}
      <BodyPhotoCard />
      <CityCard />
    </div>
  );
}
