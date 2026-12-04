"use client";

import { useEffect, useRef, useState } from "react";
import { cityLabel, type City } from "@/lib/schemas/profile";
import {
  forecastUrl,
  geocodingUrl,
  MIN_CITY_QUERY,
  parseForecast,
  parseGeocoding,
  roundCoord,
  type Coords,
  type WeatherDay,
} from "@/lib/weather";

/** El pronóstico se recuerda media hora: cambiar de página y volver no lo pide de nuevo. */
const FORECAST_TTL_MS = 30 * 60_000;
const forecasts = new Map<string, { at: number; days: WeatherDay[] }>();

function coordsKey({ latitude, longitude }: Coords): string {
  return `${roundCoord(latitude)},${roundCoord(longitude)}`;
}

async function fetchForecast(coords: Coords, signal: AbortSignal): Promise<WeatherDay[]> {
  const key = coordsKey(coords);
  const cached = forecasts.get(key);
  if (cached && Date.now() - cached.at < FORECAST_TTL_MS) return cached.days;
  const response = await fetch(forecastUrl(coords), { signal });
  if (!response.ok) throw new Error(`Open-Meteo respondió ${response.status}`);
  const days = parseForecast(await response.json());
  if (!days.length) throw new Error("El pronóstico llegó vacío");
  forecasts.set(key, { at: Date.now(), days });
  return days;
}

export type ForecastState =
  | { status: "none" }
  | { status: "loading" }
  | { status: "ready"; days: WeatherDay[] }
  | { status: "error"; message: string };

/** Pronóstico de hoy y mañana para unas coordenadas (null: todavía no hay lugar). */
export function useForecast(coords: Coords | null): ForecastState & { retry: () => void } {
  const key = coords ? coordsKey(coords) : null;
  const [result, setResult] = useState<{ key: string; state: ForecastState } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!key) return;
    const [latitude, longitude] = key.split(",").map(Number);
    const controller = new AbortController();
    fetchForecast({ latitude, longitude }, controller.signal).then(
      (days) => setResult({ key, state: { status: "ready", days } }),
      () => {
        if (controller.signal.aborted) return;
        setResult({ key, state: { status: "error", message: "No se pudo consultar el clima. La cabina funciona igual sin él." } });
      },
    );
    return () => controller.abort();
  }, [key, attempt]);

  const state: ForecastState = !key ? { status: "none" } : result?.key === key ? result.state : { status: "loading" };
  return {
    ...state,
    retry: () => {
      setResult(null);
      setAttempt((value) => value + 1);
    },
  };
}

export type HereState =
  | { status: "idle" }
  | { status: "locating" }
  | { status: "ready"; coords: Coords }
  | { status: "error"; message: string };

/** «Usar mi ubicación»: la pide al navegador, la redondea a ~1 km y no la guarda en ningún lado. */
export function useHere() {
  const [state, setState] = useState<HereState>({ status: "idle" });

  function locate() {
    if (!("geolocation" in navigator)) {
      setState({ status: "error", message: "Este navegador no puede dar tu ubicación. Elige tu ciudad." });
      return;
    }
    if (!window.isSecureContext) {
      setState({ status: "error", message: "La ubicación solo funciona en la app publicada (https). Elige tu ciudad." });
      return;
    }
    setState({ status: "locating" });
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        setState({ status: "ready", coords: { latitude: roundCoord(coords.latitude), longitude: roundCoord(coords.longitude) } }),
      (error) =>
        setState({
          status: "error",
          message:
            error.code === error.PERMISSION_DENIED
              ? "No diste permiso para usar tu ubicación. Puedes elegir tu ciudad."
              : error.code === error.TIMEOUT
                ? "Tu ubicación tardó demasiado. Intenta de nuevo o elige tu ciudad."
                : "No se pudo saber tu ubicación. Elige tu ciudad.",
        }),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 15 * 60_000 },
    );
  }

  return { state, locate, forget: () => setState({ status: "idle" }) };
}

export type CitySearchState =
  | { status: "idle" }
  | { status: "searching" }
  | { status: "done"; query: string; results: City[] }
  | { status: "error"; message: string };

/** Busca ciudades por nombre en Open-Meteo (solo viaja el texto que se escribió). */
export function useCitySearch() {
  const [state, setState] = useState<CitySearchState>({ status: "idle" });
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  async function search(query: string) {
    const clean = query.trim();
    controllerRef.current?.abort();
    if (clean.length < MIN_CITY_QUERY) {
      setState({ status: "idle" });
      return;
    }
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ status: "searching" });
    try {
      const response = await fetch(geocodingUrl(clean), { signal: controller.signal });
      if (!response.ok) throw new Error(`Open-Meteo respondió ${response.status}`);
      const results = parseGeocoding(await response.json());
      if (!controller.signal.aborted) setState({ status: "done", query: clean, results });
    } catch {
      if (!controller.signal.aborted) setState({ status: "error", message: "No se pudo buscar la ciudad. Revisa tu internet." });
    }
  }

  return { state, search, reset: () => setState({ status: "idle" }) };
}

export type ForecastDay = "hoy" | "manana";
export type WeatherPlace = { kind: "city" | "here"; label: string; coords: Coords };

/** El clima de La Cabina: la ubicación de esta vez (si se pidió) o la ciudad del perfil, para hoy o mañana. */
export function useCabinaWeather(city: City | null) {
  const here = useHere();
  const [when, setWhen] = useState<ForecastDay>("hoy");
  const place: WeatherPlace | null =
    here.state.status === "ready"
      ? { kind: "here", label: "Tu ubicación (aprox.)", coords: here.state.coords }
      : city
        ? { kind: "city", label: cityLabel(city), coords: city }
        : null;
  const forecast = useForecast(place?.coords ?? null);
  const day = forecast.status === "ready" ? (forecast.days[when === "manana" ? 1 : 0] ?? null) : null;
  return { place, here, when, setWhen, forecast, day };
}

export type CabinaWeather = ReturnType<typeof useCabinaWeather>;
