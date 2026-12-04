import { z } from "zod";
import { DATE_KEY_PATTERN } from "@/lib/dates";
import type { AiWeather } from "@/lib/schemas/api";
import type { Season } from "@/lib/schemas/enums";
import type { City } from "@/lib/schemas/profile";

/**
 * El clima de La Cabina, con Open-Meteo: gratis, sin llave y con CORS. Lo consulta el navegador, y las peticiones
 * solo llevan coordenadas redondeadas o el nombre de una ciudad, nunca datos de la cuenta.
 * Datos: Open-Meteo.com (CC BY 4.0).
 */

/** Un día del pronóstico: lo mismo que se le manda a Claude. */
export type WeatherDay = AiWeather;
export type Coords = { latitude: number; longitude: number };

const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const DAILY_FIELDS = [
  "weather_code",
  "temperature_2m_max",
  "temperature_2m_min",
  "apparent_temperature_max",
  "apparent_temperature_min",
  "precipitation_sum",
  "precipitation_probability_max",
  "wind_speed_10m_max",
  "uv_index_max",
] as const;

/** Dos decimales son ~1 km: alcanza para el clima y no revela dónde estás exactamente. */
export function roundCoord(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Pronóstico de hoy y mañana, en la hora del lugar. */
export function forecastUrl({ latitude, longitude }: Coords): string {
  const params = new URLSearchParams({
    latitude: String(roundCoord(latitude)),
    longitude: String(roundCoord(longitude)),
    daily: DAILY_FIELDS.join(","),
    timezone: "auto",
    forecast_days: "2",
  });
  return `${FORECAST_URL}?${params}`;
}

export const MIN_CITY_QUERY = 2;

export function geocodingUrl(query: string): string {
  const params = new URLSearchParams({ name: query.trim(), count: "6", language: "es", format: "json" });
  return `${GEOCODING_URL}?${params}`;
}

const round1 = (value: number) => Math.round(value * 10) / 10;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const series = z.array(z.number().nullable());

const forecastSchema = z.object({
  daily: z.object({
    time: z.array(z.string().regex(DATE_KEY_PATTERN)),
    weather_code: series,
    temperature_2m_max: series,
    temperature_2m_min: series,
    apparent_temperature_max: series,
    apparent_temperature_min: series,
    precipitation_sum: series,
    precipitation_probability_max: series,
    wind_speed_10m_max: series,
    uv_index_max: series,
  }),
});

/** Convierte la respuesta de Open-Meteo en días; descarta los que no traen temperatura o código. */
export function parseForecast(data: unknown): WeatherDay[] {
  const parsed = forecastSchema.safeParse(data);
  if (!parsed.success) return [];
  const daily = parsed.data.daily;
  return daily.time.flatMap((date, index) => {
    const code = daily.weather_code[index];
    const max = daily.temperature_2m_max[index];
    const min = daily.temperature_2m_min[index];
    if (code == null || max == null || min == null) return [];
    const rainChance = daily.precipitation_probability_max[index];
    const uv = daily.uv_index_max[index];
    return [
      {
        date,
        code: clamp(Math.round(code), 0, 99),
        tempMinC: round1(clamp(min, -60, 60)),
        tempMaxC: round1(clamp(max, -60, 60)),
        feelsMinC: round1(clamp(daily.apparent_temperature_min[index] ?? min, -80, 80)),
        feelsMaxC: round1(clamp(daily.apparent_temperature_max[index] ?? max, -80, 80)),
        rainChance: rainChance == null ? null : Math.round(clamp(rainChance, 0, 100)),
        rainMm: round1(clamp(daily.precipitation_sum[index] ?? 0, 0, 2000)),
        windKmh: round1(clamp(daily.wind_speed_10m_max[index] ?? 0, 0, 400)),
        uvIndex: uv == null ? null : round1(clamp(uv, 0, 25)),
      },
    ];
  });
}

const placeSchema = z.object({
  name: z.string().trim().min(1),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  admin1: z.string().optional(),
  country: z.string().optional(),
  country_code: z.string().optional(),
});

/**
 * Ciudades que encontró Open-Meteo (sin resultados, la respuesta no trae `results`).
 * Las de México van primero; dentro de cada grupo se respeta el orden de Open-Meteo, que pone primero las más grandes.
 */
export function parseGeocoding(data: unknown): City[] {
  const results = z.object({ results: z.array(z.unknown()).optional() }).safeParse(data);
  if (!results.success) return [];
  // Dos lugares con el mismo nombre, estado y país no se distinguen en la lista: se queda el primero.
  const seen = new Set<string>();
  const found = (results.data.results ?? []).flatMap((item) => {
    const place = placeSchema.safeParse(item);
    if (!place.success) return [];
    const { name, latitude, longitude, admin1, country, country_code } = place.data;
    const city = { name: name.slice(0, 80), region: admin1?.slice(0, 80) ?? null, country: country?.slice(0, 60) ?? null, latitude, longitude };
    const key = [city.name, city.region, city.country].join("|").toLocaleLowerCase("es");
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ city, mexico: country_code?.toUpperCase() === "MX" }];
  });
  return found.sort((a, b) => Number(b.mexico) - Number(a.mexico)).map(({ city }) => city);
}

export type WeatherIcon = "sun" | "cloud-sun" | "cloud" | "fog" | "drizzle" | "rain" | "snow" | "storm";

/** Los códigos del clima de la OMM (WMO 4677) en español. */
export function describeWeatherCode(code: number): { label: string; icon: WeatherIcon } {
  if (code === 0) return { label: "Despejado", icon: "sun" };
  if (code === 1) return { label: "Casi despejado", icon: "cloud-sun" };
  if (code === 2) return { label: "Medio nublado", icon: "cloud-sun" };
  if (code === 3) return { label: "Nublado", icon: "cloud" };
  if (code === 45 || code === 48) return { label: "Neblina", icon: "fog" };
  if (code >= 51 && code <= 57) return { label: "Llovizna", icon: "drizzle" };
  if (code === 61 || code === 80) return { label: "Lluvia ligera", icon: "rain" };
  if (code === 65 || code === 82) return { label: "Lluvia fuerte", icon: "rain" };
  if ((code >= 61 && code <= 67) || code === 81) return { label: "Lluvia", icon: "rain" };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: "Nieve", icon: "snow" };
  if (code >= 95) return { label: "Tormenta", icon: "storm" };
  return { label: "Variable", icon: "cloud" };
}

function isStorm(code: number): boolean {
  return code >= 95;
}

/** Probabilidad de lluvia; si el pronóstico no la trae, se estima con los milímetros. */
export function rainChanceOf(day: Pick<WeatherDay, "rainChance" | "rainMm">): number {
  if (day.rainChance != null) return day.rainChance;
  return day.rainMm >= 5 ? 80 : day.rainMm >= 1 ? 50 : 0;
}

/**
 * La temporada del tablero que va con el clima (con la sensación térmica): Invierno si hace frío, Verano si hace
 * calor y ninguna (ropa de todo el año) si está templado. La persona la puede cambiar.
 */
export function suggestSeason(day: Pick<WeatherDay, "feelsMinC" | "feelsMaxC">): Season | null {
  const mean = (day.feelsMinC + day.feelsMaxC) / 2;
  if (day.feelsMaxC <= 18 || mean <= 13) return "invierno";
  if (day.feelsMaxC >= 28 && mean >= 20) return "verano";
  return null;
}

export type WeatherAlert = { kind: "lluvia" | "frio" | "calor" | "capas" | "viento" | "sol"; text: string };

const degrees = (value: number) => `${Math.round(value)} °C`;

/** Avisos para vestirse: lluvia, frío, calor, cambios fuertes de temperatura, viento y sol. */
export function weatherAlerts(day: WeatherDay): WeatherAlert[] {
  const alerts: WeatherAlert[] = [];
  const rain = rainChanceOf(day);
  if (isStorm(day.code)) {
    alerts.push({ kind: "lluvia", text: "Hay tormenta: calzado cerrado y una chamarra que aguante el agua." });
  } else if (rain >= 60 || day.rainMm >= 5) {
    alerts.push({ kind: "lluvia", text: `Va a llover (${rain}%): calzado cerrado y una chamarra que aguante el agua.` });
  } else if (rain >= 30 || day.rainMm >= 1) {
    alerts.push({ kind: "lluvia", text: `Puede llover (${rain}%): ten a la mano una capa ligera.` });
  }

  if (day.feelsMaxC <= 12) {
    alerts.push({ kind: "frio", text: `Frío todo el día (máxima de ${degrees(day.feelsMaxC)}): abrígate bien.` });
  } else if (day.feelsMinC <= 8) {
    alerts.push({ kind: "frio", text: `Frío en la mañana y en la noche (${degrees(day.feelsMinC)}): lleva una capa.` });
  } else if (day.feelsMaxC - day.feelsMinC >= 15) {
    alerts.push({
      kind: "capas",
      text: `Cambia mucho entre la mañana y la tarde (de ${degrees(day.feelsMinC)} a ${degrees(day.feelsMaxC)}): vístete en capas.`,
    });
  }
  if (day.feelsMaxC >= 32) {
    alerts.push({ kind: "calor", text: `Calor fuerte (${degrees(day.feelsMaxC)}): telas ligeras y colores claros.` });
  }
  if (day.windKmh >= 40) {
    alerts.push({ kind: "viento", text: `Mucho viento (${Math.round(day.windKmh)} km/h): mejor nada muy suelto ni muy ligero.` });
  }
  if ((day.uvIndex ?? 0) >= 8) {
    alerts.push({ kind: "sol", text: `Sol muy fuerte (UV ${Math.round(day.uvIndex ?? 0)}): una gorra o unos lentes suman.` });
  }
  return alerts;
}

/** "11–24 °C" */
export function temperatureRange(day: Pick<WeatherDay, "tempMinC" | "tempMaxC">): string {
  return `${Math.round(day.tempMinC)}–${Math.round(day.tempMaxC)} °C`;
}
