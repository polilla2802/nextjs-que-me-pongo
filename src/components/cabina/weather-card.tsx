"use client";

import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  LoaderCircle,
  LocateFixed,
  MapPin,
  RotateCcw,
  Shirt,
  Snowflake,
  Sun,
  Thermometer,
  Umbrella,
  Wind,
  type LucideIcon,
} from "lucide-react";
import { useId, useState } from "react";
import { CitySearch } from "@/components/weather/city-search";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import type { CabinaWeather } from "@/lib/client/use-weather";
import { cityLabel, type City } from "@/lib/schemas/profile";
import {
  describeWeatherCode,
  rainChanceOf,
  temperatureRange,
  weatherAlerts,
  type WeatherAlert,
  type WeatherDay,
  type WeatherIcon,
} from "@/lib/weather";

const WEATHER_ICONS: Readonly<Record<WeatherIcon, LucideIcon>> = {
  sun: Sun,
  "cloud-sun": CloudSun,
  cloud: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  snow: CloudSnow,
  storm: CloudLightning,
};

const ALERT_ICONS: Readonly<Record<WeatherAlert["kind"], LucideIcon>> = {
  lluvia: Umbrella,
  frio: Snowflake,
  calor: Thermometer,
  capas: Shirt,
  viento: Wind,
  sol: Sun,
};

type Props = {
  weather: CabinaWeather;
  city: City | null;
  onSaveCity: (city: City) => Promise<void>;
  /** Por qué el tablero tiene esa temporada, si la eligió el clima. */
  seasonNote: string | null;
};

/** El clima del día en La Cabina: con él se elige la temporada, se avisa de lluvia o frío y se le pasa a la IA. */
export function WeatherCard({ weather, city, onSaveCity, seasonNote }: Props) {
  const titleId = useId();
  const [choosing, setChoosing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const { place, here, when, setWhen, forecast, day } = weather;
  const locating = here.state.status === "locating";

  async function pick(next: City) {
    setSaving(true);
    setSaveError(null);
    try {
      await onSaveCity(next);
      // La ciudad que acaba de elegir manda sobre la ubicación de esta vez.
      here.forget();
      setChoosing(false);
    } catch {
      setSaveError("No se pudo guardar tu ciudad. Revisa tu conexión.");
    } finally {
      setSaving(false);
    }
  }

  const locateButton = (
    <button
      type="button"
      onClick={here.locate}
      disabled={locating}
      className="inline-flex items-center gap-1.5 font-semibold underline-offset-2 hover:underline disabled:opacity-60"
    >
      {locating ? <LoaderCircle aria-hidden className="size-3.5 animate-spin" /> : <LocateFixed aria-hidden className="size-3.5" />}
      {locating ? "Buscando tu ubicación…" : "Usar mi ubicación"}
    </button>
  );
  const credit = (
    <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="ml-auto text-muted hover:underline">
      Clima: Open-Meteo
    </a>
  );
  const hereError = here.state.status === "error" && (
    <p role="alert" className="text-xs text-danger">
      {here.state.message}
    </p>
  );

  if (!place) {
    return (
      <section aria-labelledby={titleId} className="flex flex-col gap-3 border border-line bg-paper p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <CloudSun aria-hidden className="size-9 shrink-0 text-accent" strokeWidth={1.5} />
          <div>
            <h2 id={titleId} className="font-display text-base font-extrabold uppercase tracking-wide">
              ¿Qué clima hace?
            </h2>
            <p className="text-sm text-muted">
              Guarda tu ciudad o usa tu ubicación y la cabina te viste para el clima: elige la temporada y te avisa si va a
              llover o a hacer frío. Tu ubicación se usa solo esa vez y no se guarda.
            </p>
          </div>
        </div>
        <CitySearch onPick={(next) => void pick(next)} busy={saving} />
        {saveError && (
          <p role="alert" className="text-sm text-danger">
            {saveError}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
          {locateButton}
          {credit}
        </div>
        {hereError}
      </section>
    );
  }

  return (
    <section aria-labelledby={titleId} aria-busy={forecast.status === "loading"} className="flex flex-col gap-3 border border-line bg-paper p-4 sm:p-5">
      {forecast.status === "ready" && day ? (
        <DaySummary titleId={titleId} day={day} label={`${when === "hoy" ? "Hoy" : "Mañana"} en ${place.label}`} when={when} onWhen={setWhen} />
      ) : forecast.status === "error" ? (
        <div className="flex flex-wrap items-center gap-3">
          <p id={titleId} role="alert" className="text-sm text-danger">
            {forecast.message}
          </p>
          <Button size="sm" variant="secondary" onClick={forecast.retry}>
            <RotateCcw className="size-3.5" /> Reintentar
          </Button>
        </div>
      ) : (
        <p id={titleId} role="status" className="flex items-center gap-2 text-sm text-muted">
          <LoaderCircle aria-hidden className="size-4 animate-spin" /> Consultando el clima de {place.label}…
        </p>
      )}

      {day && <Alerts day={day} />}
      {seasonNote && <p className="text-xs text-muted">{seasonNote}</p>}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-3 text-xs">
        {place.kind === "here" ? (
          city ? (
            <button type="button" onClick={here.forget} className="inline-flex items-center gap-1.5 font-semibold underline-offset-2 hover:underline">
              <MapPin aria-hidden className="size-3.5" /> Volver a {cityLabel(city)}
            </button>
          ) : null
        ) : (
          locateButton
        )}
        <button
          type="button"
          aria-expanded={choosing}
          onClick={() => setChoosing((open) => !open)}
          className="inline-flex items-center gap-1.5 font-semibold underline-offset-2 hover:underline"
        >
          <MapPin aria-hidden className="size-3.5" /> {city ? "Cambiar ciudad" : "Guardar mi ciudad"}
        </button>
        {credit}
      </div>
      {hereError}

      {choosing && (
        <div className="flex flex-col gap-2 border-t border-line pt-3">
          <CitySearch onPick={(next) => void pick(next)} busy={saving} />
          {saveError && (
            <p role="alert" className="text-sm text-danger">
              {saveError}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function DaySummary({
  titleId,
  day,
  label,
  when,
  onWhen,
}: {
  titleId: string;
  day: WeatherDay;
  label: string;
  when: CabinaWeather["when"];
  onWhen: CabinaWeather["setWhen"];
}) {
  const { label: sky, icon } = describeWeatherCode(day.code);
  const Icon = WEATHER_ICONS[icon];
  const details = [
    `Sensación ${Math.round(day.feelsMinC)}–${Math.round(day.feelsMaxC)} °C`,
    `Lluvia ${rainChanceOf(day)}%`,
    `Viento ${Math.round(day.windKmh)} km/h`,
    day.uvIndex != null ? `UV ${Math.round(day.uvIndex)}` : null,
  ].filter(Boolean);

  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        <Icon aria-hidden className="size-10 shrink-0 text-accent" strokeWidth={1.5} />
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">{label}</p>
          <h2 id={titleId} className="font-display text-lg font-extrabold uppercase leading-tight tracking-wide">
            {sky} · {temperatureRange(day)}
          </h2>
          <p className="mt-0.5 text-xs text-muted">{details.join(" · ")}</p>
        </div>
      </div>
      <div role="group" aria-label="Para qué día" className="flex shrink-0 border border-ink text-xs font-semibold uppercase tracking-wide">
        {(["hoy", "manana"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={when === value}
            onClick={() => onWhen(value)}
            className={cn("px-3 py-1.5 transition-colors", when === value ? "bg-ink text-paper" : "hover:bg-surface")}
          >
            {value === "hoy" ? "Hoy" : "Mañana"}
          </button>
        ))}
      </div>
    </div>
  );
}

function Alerts({ day }: { day: WeatherDay }) {
  const alerts = weatherAlerts(day);
  if (!alerts.length) return null;
  return (
    <ul className="flex flex-col gap-1.5">
      {alerts.map((alert) => {
        const Icon = ALERT_ICONS[alert.kind];
        return (
          <li key={alert.kind} className="flex items-start gap-2 text-sm">
            <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" />
            {alert.text}
          </li>
        );
      })}
    </ul>
  );
}
