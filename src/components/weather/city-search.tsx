"use client";

import { LoaderCircle, MapPin, Search } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { INPUT } from "@/components/ui/field";
import { useCitySearch } from "@/lib/client/use-weather";
import type { City } from "@/lib/schemas/profile";
import { MIN_CITY_QUERY } from "@/lib/weather";

type Props = {
  onPick: (city: City) => void;
  /** Mientras se guarda la ciudad elegida. */
  busy?: boolean;
};

/** Buscar una ciudad por su nombre (Open-Meteo) y elegirla de la lista. */
export function CitySearch({ onPick, busy = false }: Props) {
  const inputId = useId();
  const [query, setQuery] = useState("");
  const { state, search } = useCitySearch();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void search(query);
  }

  return (
    <div className="flex flex-col gap-3">
      <form role="search" onSubmit={submit} className="flex gap-2">
        <label htmlFor={inputId} className="sr-only">
          Tu ciudad
        </label>
        <input
          id={inputId}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Escribe tu ciudad, p. ej. Guadalajara"
          autoComplete="address-level2"
          maxLength={80}
          className={INPUT}
        />
        <Button type="submit" disabled={query.trim().length < MIN_CITY_QUERY || state.status === "searching"} className="shrink-0">
          {state.status === "searching" ? <LoaderCircle className="size-4 animate-spin" /> : <Search className="size-4" />}
          <span className="max-sm:sr-only">Buscar</span>
        </Button>
      </form>

      {state.status === "error" && (
        <p role="alert" className="text-sm text-danger">
          {state.message}
        </p>
      )}

      {state.status === "done" &&
        (state.results.length ? (
          <ul aria-label="Ciudades encontradas" className="flex flex-col divide-y divide-line border border-line">
            {state.results.map((city) => (
              <li key={`${city.latitude},${city.longitude}`}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onPick(city)}
                  className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm hover:bg-surface disabled:opacity-50"
                >
                  <MapPin aria-hidden className="size-4 shrink-0 text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold">{city.name}</span>{" "}
                    <span className="text-muted">{[city.region, city.country].filter(Boolean).join(", ")}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p role="status" className="text-sm text-muted">
            No encontramos «{state.query}». Prueba con otro nombre o sin acentos.
          </p>
        ))}
    </div>
  );
}
