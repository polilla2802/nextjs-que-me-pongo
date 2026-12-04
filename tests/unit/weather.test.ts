import { describe, expect, it } from "vitest";
import { aiWeatherSchema, outfitsRequestSchema } from "@/lib/schemas/api";
import { cityLabel, parseProfileDraft } from "@/lib/schemas/profile";
import { formatRequest, formatWeather } from "@/lib/server/prompts/outfits";
import {
  describeWeatherCode,
  forecastUrl,
  geocodingUrl,
  parseForecast,
  parseGeocoding,
  rainChanceOf,
  roundCoord,
  suggestSeason,
  weatherAlerts,
  type WeatherDay,
} from "@/lib/weather";

// Respuesta real de Open-Meteo (Guadalajara, 3 de diciembre de 2026), recortada a lo que se pide.
const FORECAST = {
  latitude: 20.702986,
  longitude: -103.36362,
  timezone: "America/Mexico_City",
  daily: {
    time: ["2026-12-03", "2026-12-04"],
    weather_code: [1, 2],
    temperature_2m_max: [23.6, 23.1],
    temperature_2m_min: [11.2, 11.5],
    apparent_temperature_max: [24.8, 23.6],
    apparent_temperature_min: [11.0, 11.5],
    precipitation_sum: [0.0, 0.0],
    precipitation_probability_max: [0, 0],
    wind_speed_10m_max: [7.2, 6.9],
    uv_index_max: [6.55, 6.55],
  },
};

function day(overrides: Partial<WeatherDay> = {}): WeatherDay {
  return {
    date: "2026-12-03",
    code: 1,
    tempMinC: 12,
    tempMaxC: 24,
    feelsMinC: 12,
    feelsMaxC: 24,
    rainChance: 0,
    rainMm: 0,
    windKmh: 8,
    uvIndex: 5,
    ...overrides,
  };
}

describe("Open-Meteo", () => {
  it("convierte el pronóstico en días, con la sensación térmica, la lluvia y el UV", () => {
    const days = parseForecast(FORECAST);
    expect(days).toHaveLength(2);
    expect(days[0]).toEqual({
      date: "2026-12-03",
      code: 1,
      tempMinC: 11.2,
      tempMaxC: 23.6,
      feelsMinC: 11,
      feelsMaxC: 24.8,
      rainChance: 0,
      rainMm: 0,
      windKmh: 7.2,
      uvIndex: 6.6,
    });
    // Lo que sale es exactamente lo que acepta el servidor.
    for (const parsed of days) expect(aiWeatherSchema.safeParse(parsed).success).toBe(true);
  });

  it("aguanta datos faltantes: sin sensación usa la temperatura; sin temperatura descarta el día", () => {
    const partial = structuredClone(FORECAST);
    partial.daily.apparent_temperature_max = [null as unknown as number, 23.6];
    partial.daily.precipitation_probability_max = [null as unknown as number, 40];
    partial.daily.temperature_2m_min = [11.2, null as unknown as number];
    const days = parseForecast(partial);
    expect(days).toHaveLength(1);
    expect(days[0].feelsMaxC).toBe(23.6);
    expect(days[0].rainChance).toBeNull();
    expect(parseForecast({ error: true, reason: "Latitude must be in range" })).toEqual([]);
  });

  it("redondea la ubicación a ~1 km antes de pedir el clima", () => {
    expect(roundCoord(20.677382)).toBe(20.68);
    expect(roundCoord(-103.347491)).toBe(-103.35);
    const url = new URL(forecastUrl({ latitude: 20.677382, longitude: -103.347491 }));
    expect(url.origin).toBe("https://api.open-meteo.com");
    expect(url.searchParams.get("latitude")).toBe("20.68");
    expect(url.searchParams.get("longitude")).toBe("-103.35");
    expect(url.searchParams.get("timezone")).toBe("auto");
    expect(url.searchParams.get("forecast_days")).toBe("2");
    expect(url.searchParams.get("daily")).toContain("apparent_temperature_max");
  });

  it("busca ciudades en español y lee los resultados (sin resultados no hay `results`)", () => {
    const url = new URL(geocodingUrl("  San Luis Potosí "));
    expect(url.searchParams.get("name")).toBe("San Luis Potosí");
    expect(url.searchParams.get("language")).toBe("es");
    const cities = parseGeocoding({
      results: [
        { id: 4005539, name: "Guadalajara", admin1: "Estado de Jalisco", country: "México", latitude: 20.67738, longitude: -103.34749 },
        { id: 1, name: "Sin coordenadas" },
        { id: 3121070, name: "Guadalajara", country: "España", latitude: 40.62862, longitude: -3.16185 },
      ],
    });
    expect(cities).toEqual([
      { name: "Guadalajara", region: "Estado de Jalisco", country: "México", latitude: 20.67738, longitude: -103.34749 },
      { name: "Guadalajara", region: null, country: "España", latitude: 40.62862, longitude: -3.16185 },
    ]);
    expect(parseGeocoding({ generationtime_ms: 0.17 })).toEqual([]);
  });

  it("no repite lugares que en la lista se verían iguales (se queda el primero, el más grande)", () => {
    const cities = parseGeocoding({
      results: [
        { id: 1, name: "Toluca", admin1: "Estado de Chiapas", country: "México", latitude: 16.95, longitude: -92.33 },
        { id: 2, name: "Toluca", admin1: "Estado de Puebla", country: "México", latitude: 18.9, longitude: -97.5 },
        { id: 3, name: "Toluca", admin1: "Estado de Chiapas", country: "México", latitude: 15.6, longitude: -92.1 },
      ],
    });
    expect(cities.map((city) => [city.region, city.latitude])).toEqual([
      ["Estado de Chiapas", 16.95],
      ["Estado de Puebla", 18.9],
    ]);
  });

  it("pone primero las ciudades de México, sin cambiar el orden dentro de cada grupo", () => {
    const cities = parseGeocoding({
      results: [
        { id: 1, name: "San Luis", admin1: "Provincia de San Luis", country: "Argentina", country_code: "AR", latitude: -33.3, longitude: -66.34 },
        { id: 2, name: "San Luis Potosí", admin1: "Estado de San Luis Potosí", country: "México", country_code: "MX", latitude: 22.15, longitude: -100.98 },
        { id: 3, name: "San Luis", admin1: "Missouri", country: "Estados Unidos", country_code: "US", latitude: 38.63, longitude: -90.2 },
        { id: 4, name: "San Luis Río Colorado", admin1: "Estado de Sonora", country: "México", country_code: "MX", latitude: 32.46, longitude: -114.77 },
      ],
    });
    expect(cities.map((city) => city.name + (city.country === "México" ? "" : ` (${city.country})`))).toEqual([
      "San Luis Potosí",
      "San Luis Río Colorado",
      "San Luis (Argentina)",
      "San Luis (Estados Unidos)",
    ]);
  });

  it("nombra el clima en español según el código de la OMM", () => {
    expect(describeWeatherCode(0)).toEqual({ label: "Despejado", icon: "sun" });
    expect(describeWeatherCode(2).label).toBe("Medio nublado");
    expect(describeWeatherCode(45).icon).toBe("fog");
    expect(describeWeatherCode(53).label).toBe("Llovizna");
    expect(describeWeatherCode(61).label).toBe("Lluvia ligera");
    expect(describeWeatherCode(63).label).toBe("Lluvia");
    expect(describeWeatherCode(82).label).toBe("Lluvia fuerte");
    expect(describeWeatherCode(75).icon).toBe("snow");
    expect(describeWeatherCode(96).label).toBe("Tormenta");
    expect(describeWeatherCode(42).label).toBe("Variable");
  });
});

describe("el clima en La Cabina", () => {
  it("elige la temporada con la sensación térmica: frío → Invierno, calor → Verano, templado → ninguna", () => {
    expect(suggestSeason(day({ feelsMinC: 0, feelsMaxC: 17 }))).toBe("invierno"); // Toluca en diciembre
    expect(suggestSeason(day({ feelsMinC: 7, feelsMaxC: 19 }))).toBe("invierno"); // promedio de 13
    expect(suggestSeason(day({ feelsMinC: 11, feelsMaxC: 24.8 }))).toBeNull(); // Guadalajara hoy
    expect(suggestSeason(day({ feelsMinC: 6, feelsMaxC: 21 }))).toBeNull(); // CDMX: frío en la mañana, pero templado
    expect(suggestSeason(day({ feelsMinC: 17, feelsMaxC: 34 }))).toBe("verano"); // Guadalajara en mayo
    expect(suggestSeason(day({ feelsMinC: 10, feelsMaxC: 29 }))).toBeNull(); // calor solo a mediodía
  });

  it("avisa de lluvia, frío, cambios fuertes, calor, viento y sol; un día templado no trae avisos", () => {
    expect(weatherAlerts(day())).toEqual([]);
    expect(weatherAlerts(day({ rainChance: 70 }))[0]).toMatchObject({ kind: "lluvia", text: expect.stringContaining("Va a llover (70%)") });
    expect(weatherAlerts(day({ rainChance: 40 }))[0].text).toContain("Puede llover (40%)");
    expect(weatherAlerts(day({ code: 95, rainChance: 20 }))[0].text).toContain("tormenta");
    expect(weatherAlerts(day({ feelsMinC: 2, feelsMaxC: 10 })).map((alert) => alert.kind)).toEqual(["frio"]);
    expect(weatherAlerts(day({ feelsMinC: 6, feelsMaxC: 21 }))[0].text).toContain("Frío en la mañana y en la noche (6 °C)");
    expect(weatherAlerts(day({ feelsMinC: 12, feelsMaxC: 29 })).map((alert) => alert.kind)).toEqual(["capas"]);
    expect(weatherAlerts(day({ feelsMinC: 24, feelsMaxC: 35 })).map((alert) => alert.kind)).toEqual(["calor"]);
    expect(weatherAlerts(day({ windKmh: 45, uvIndex: 9 })).map((alert) => alert.kind)).toEqual(["viento", "sol"]);
  });

  it("si el pronóstico no trae la probabilidad de lluvia, la estima con los milímetros", () => {
    expect(rainChanceOf({ rainChance: null, rainMm: 0 })).toBe(0);
    expect(rainChanceOf({ rainChance: null, rainMm: 2 })).toBe(50);
    expect(rainChanceOf({ rainChance: null, rainMm: 8 })).toBe(80);
    expect(rainChanceOf({ rainChance: 15, rainMm: 8 })).toBe(15);
  });

  it("a Claude le llega el clima en una línea, solo con números (sin ciudad ni ubicación)", () => {
    const today = "2026-12-03";
    expect(formatWeather(day({ rainChance: 60, rainMm: 3.5, uvIndex: 7.4 }), today)).toBe(
      "- Clima para hoy (2026-12-03): casi despejado; de 12 a 24 °C (sensación térmica de 12 a 24 °C); 60% de probabilidad de lluvia (3.5 mm); viento hasta 8 km/h; índice UV 7",
    );
    expect(formatWeather(day({ date: "2026-12-04", uvIndex: null }), today)).toMatch(/^- Clima para mañana \(2026-12-04\):.*km\/h$/);

    const base = { formality: "casual" as const, season: null, occasion: null, notes: "", today };
    const extras = { locked: [], avoid: [], previous: [] };
    expect(formatRequest({ ...base, weather: day() }, extras)).toContain("- Clima para hoy");
    expect(formatRequest(base, extras)).not.toContain("Clima");
  });

  it("el servidor acepta peticiones con y sin clima, y rechaza un clima imposible", () => {
    const request = {
      formality: "casual",
      season: null,
      occasion: null,
      notes: "",
      today: "2026-12-03",
      lockedIds: [],
      avoidIds: [],
      previous: [],
      profile: { styles: [], favoriteColors: [], avoidColors: [] },
      catalog: [
        {
          id: "a",
          name: "Playera",
          type: "playera",
          formality: "casual",
          seasons: [],
          colors: [],
          colorFamilies: ["negro"],
          pattern: "liso",
          printPlacement: "ninguno",
          fit: null,
          material: null,
          occasions: [],
          styles: [],
          description: "",
          condition: null,
          favorite: false,
          timesWorn: 0,
          lastWorn: null,
        },
      ],
    };
    expect(outfitsRequestSchema.safeParse(request).success).toBe(true);
    expect(outfitsRequestSchema.safeParse({ ...request, weather: day() }).success).toBe(true);
    expect(outfitsRequestSchema.safeParse({ ...request, weather: day({ rainChance: 140 }) }).success).toBe(false);
  });
});

describe("la ciudad del perfil", () => {
  it("se muestra corta: sin «Estado de», sin repetir el nombre y sin el país si es México", () => {
    expect(cityLabel({ name: "Guadalajara", region: "Estado de Jalisco", country: "México" })).toBe("Guadalajara, Jalisco");
    expect(cityLabel({ name: "Ciudad de México", region: "Ciudad de México", country: "México" })).toBe("Ciudad de México");
    expect(cityLabel({ name: "Toluca de Lerdo", region: "Estado de México", country: "México" })).toBe("Toluca de Lerdo, Estado de México");
    expect(cityLabel({ name: "Guadalajara", region: "Comunidad Autónoma de Castilla-La Mancha", country: "España" })).toBe(
      "Guadalajara, Castilla-La Mancha, España",
    );
    expect(cityLabel({ name: "Mérida", region: null, country: null })).toBe("Mérida");
  });

  it("se lee del perfil si es válida; si no, se ignora sin tirar el resto", () => {
    const city = { name: "Guadalajara", region: "Estado de Jalisco", country: "México", latitude: 20.67738, longitude: -103.34749 };
    expect(parseProfileDraft({ displayName: "Ana", city }).city).toEqual(city);
    const broken = parseProfileDraft({ displayName: "Ana", city: { name: "X", latitude: 200, longitude: 0 } });
    expect(broken.city).toBeUndefined();
    expect(broken.displayName).toBe("Ana");
  });
});
