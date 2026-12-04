"use client";

import { MapPin } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { CitySearch } from "@/components/weather/city-search";
import { saveCity } from "@/lib/data/profile";
import { useProfile } from "@/lib/data/profile-context";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import { cityLabel, type City } from "@/lib/schemas/profile";

type Message = { kind: "error" | "success"; text: string };

/** La ciudad del clima de La Cabina (aparece al terminar el perfil). */
export function CityCard() {
  const user = useCurrentUser();
  const profile = useProfile();
  const titleId = useId();
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  if (profile.status !== "ready" || !profile.complete) return null;
  const city = profile.profile.city ?? null;

  async function save(next: City | null) {
    setBusy(true);
    setMessage(null);
    try {
      await saveCity(user.uid, next);
      setChoosing(false);
      if (next) setMessage({ kind: "success", text: `Listo: La Cabina usará el clima de ${cityLabel(next)}.` });
    } catch {
      setMessage({ kind: "error", text: "No se pudo guardar tu ciudad. Revisa tu conexión." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={titleId} className="mx-auto flex w-full max-w-3xl flex-col gap-4 border border-line p-5 md:p-7">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">La Cabina · Clima</p>
        <h2 id={titleId} className="mt-1 font-display text-xl font-extrabold uppercase tracking-wide">
          Tu ciudad
        </h2>
        <p className="mt-1 text-sm text-muted">
          Con el clima de tu ciudad, La Cabina elige la temporada y te avisa si va a llover o a hacer frío. A la IA solo le
          llegan la temperatura, la lluvia y el viento, nunca tu ciudad.
        </p>
      </div>

      {city && !choosing ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex items-center gap-2 font-semibold">
            <MapPin aria-hidden className="size-4 text-accent" /> {cityLabel(city)}
          </p>
          <Button size="sm" variant="secondary" onClick={() => setChoosing(true)}>
            Cambiar
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save(null)}>
            Quitar
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <CitySearch onPick={(next) => void save(next)} busy={busy} />
          {city && (
            <Button size="sm" variant="ghost" onClick={() => setChoosing(false)} className="self-start">
              Cancelar
            </Button>
          )}
        </div>
      )}

      {message && (
        <p role={message.kind === "error" ? "alert" : "status"} className={cn("text-sm", message.kind === "error" ? "text-danger" : "text-success")}>
          {message.text}
        </p>
      )}
    </section>
  );
}
