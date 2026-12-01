"use client";

import { onSnapshot } from "firebase/firestore";
import { createContext, use, useEffect, useState, type ReactNode } from "react";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import { isProfileComplete, parseProfileDraft, type ProfileDraft } from "@/lib/schemas/profile";
import { profileRef } from "./profile";

type ProfileState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; exists: boolean; profile: ProfileDraft; complete: boolean };

const ProfileContext = createContext<ProfileState | null>(null);

/** Mantiene el perfil de users/{uid} sincronizado en tiempo real. */
export function ProfileProvider({ children }: { children: ReactNode }) {
  const user = useCurrentUser();
  const [state, setState] = useState<ProfileState>({ status: "loading" });

  useEffect(
    () =>
      onSnapshot(
        profileRef(user.uid),
        (snapshot) => {
          const profile = parseProfileDraft(snapshot.data());
          setState({
            status: "ready",
            exists: snapshot.exists(),
            profile,
            complete: Boolean(profile.onboardingCompleted) && isProfileComplete(profile),
          });
        },
        (error) => {
          setState({
            status: "error",
            message:
              error.code === "permission-denied"
                ? "No tienes permiso para leer tu perfil. ¿Ya se publicaron las reglas de Firestore?"
                : "No se pudo cargar tu perfil. Revisa tu conexión.",
          });
        },
      ),
    [user.uid],
  );

  return <ProfileContext value={state}>{children}</ProfileContext>;
}

export function useProfile(): ProfileState {
  const value = use(ProfileContext);
  if (!value) throw new Error("useProfile debe usarse dentro de <ProfileProvider>");
  return value;
}
