"use client";

import { FirebaseError } from "firebase/app";
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { getFirebaseAuth } from "./client";

export type AuthStatus = "loading" | "signed-in" | "signed-out";

type AuthContextValue = {
  status: AuthStatus;
  user: User | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/** Mensajes en español para los errores de inicio de sesión más comunes. */
export function describeAuthError(error: unknown): string | null {
  if (!(error instanceof FirebaseError)) return "No se pudo iniciar sesión. Intenta de nuevo.";
  switch (error.code) {
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return null; // El usuario cerró la ventana: no es un error que mostrar.
    case "auth/popup-blocked":
      return "Tu navegador bloqueó la ventana de Google. Permite ventanas emergentes para este sitio.";
    case "auth/unauthorized-domain":
      return "Este dominio no está autorizado en Firebase Auth.";
    case "auth/network-request-failed":
      return "Sin conexión. Revisa tu internet e intenta de nuevo.";
    default:
      return "No se pudo iniciar sesión. Intenta de nuevo.";
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");

  useEffect(
    () =>
      onAuthStateChanged(getFirebaseAuth(), (nextUser) => {
        setUser(nextUser);
        setStatus(nextUser ? "signed-in" : "signed-out");
      }),
    [],
  );

  const signInWithGoogle = useCallback(async () => {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    await signInWithPopup(getFirebaseAuth(), provider);
  }, []);

  const signOut = useCallback(() => firebaseSignOut(getFirebaseAuth()), []);

  const value = useMemo(
    () => ({ status, user, signInWithGoogle, signOut }),
    [status, user, signInWithGoogle, signOut],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthContextValue {
  const value = use(AuthContext);
  if (!value) throw new Error("useAuth debe usarse dentro de <AuthProvider>");
  return value;
}

/** Para componentes que solo se renderizan con sesión (dentro de AuthGate). */
export function useCurrentUser(): User {
  const { user } = useAuth();
  if (!user) throw new Error("useCurrentUser requiere una sesión activa");
  return user;
}
