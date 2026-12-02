"use client";

import { Camera, LogOut, User as UserIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/firebase/auth-context";

/** Avatar con menú: perfil, probador y cerrar sesión. */
export function UserMenu() {
  const { user, signOut } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label="Mi cuenta"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex size-8 items-center justify-center overflow-hidden rounded-full border border-line hover:border-ink"
      >
        {user?.photoURL ? (
          <Image src={user.photoURL} alt="" width={32} height={32} unoptimized referrerPolicy="no-referrer" />
        ) : (
          <UserIcon className="size-5" strokeWidth={1.6} />
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-40 w-64 border border-line bg-paper p-2 shadow-lg">
          {user ? (
            <>
              <div className="border-b border-line px-3 py-2">
                <p className="truncate text-sm font-semibold">{user.displayName ?? "Mi cuenta"}</p>
                <p className="truncate text-xs text-muted">{user.email}</p>
              </div>
              <Link
                href="/perfil"
                onClick={() => setOpen(false)}
                className="flex items-center gap-2 px-3 py-2.5 text-sm hover:bg-surface"
              >
                <UserIcon className="size-4" /> Mi perfil
              </Link>
              <Link
                href="/probador"
                onClick={() => setOpen(false)}
                className="flex items-center gap-2 px-3 py-2.5 text-sm hover:bg-surface"
              >
                <Camera className="size-4" /> Probador (fotos con IA)
              </Link>
              <button
                type="button"
                onClick={async () => {
                  setOpen(false);
                  await signOut();
                  router.replace("/");
                }}
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-surface"
              >
                <LogOut className="size-4" /> Cerrar sesión
              </button>
            </>
          ) : (
            <Link href="/" className="block px-3 py-2.5 text-sm hover:bg-surface">
              Iniciar sesión
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
