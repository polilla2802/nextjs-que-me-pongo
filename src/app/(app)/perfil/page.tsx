import type { Metadata } from "next";
import { BodyPhotoCard } from "@/components/profile/body-photo-card";
import { ProfileWizard } from "@/components/profile/profile-wizard";

export const metadata: Metadata = { title: "Mi perfil" };

export default function ProfilePage() {
  return (
    <div className="flex flex-col gap-10">
      <ProfileWizard />
      {/* Aparece cuando el perfil ya está completo (después del onboarding). */}
      <BodyPhotoCard />
    </div>
  );
}
