"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { describeAuthError, useAuth } from "@/lib/firebase/auth-context";

/** Botón de entrada con Google; si ya hay sesión, manda directo al clóset. */
export function LandingCta() {
  const { status, signInWithGoogle } = useAuth();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status === "signed-in") router.replace("/closet");
  }, [status, router]);

  async function handleClick() {
    setPending(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch (signInError) {
      setError(describeAuthError(signInError));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Button size="lg" onClick={handleClick} disabled={status !== "signed-out" || pending} className="w-full sm:w-auto">
        <GoogleMark />
        {status === "signed-in" ? "Entrando…" : pending ? "Abriendo Google…" : "Entrar con Google"}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-5 rounded-full bg-paper p-0.5">
      <path fill="#4285F4" d="M22.5 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h5.9a5.05 5.05 0 0 1-2.2 3.3v2.75h3.55c2.08-1.92 3.25-4.74 3.25-8.08z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.65l-3.55-2.75c-.98.66-2.24 1.05-3.73 1.05-2.86 0-5.29-1.93-6.16-4.53H2.17v2.84A11 11 0 0 0 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.12A6.6 6.6 0 0 1 5.5 12c0-.74.13-1.45.34-2.12V7.04H2.17A11 11 0 0 0 1 12c0 1.77.42 3.45 1.17 4.96l3.67-2.84z" />
      <path fill="#EA4335" d="M12 5.35c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.56 10.56 0 0 0 12 1 11 11 0 0 0 2.17 7.04l3.67 2.84C6.71 7.28 9.14 5.35 12 5.35z" />
    </svg>
  );
}
