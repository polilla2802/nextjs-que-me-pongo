/**
 * Fechas como texto "AAAA-MM-DD" en la hora local del usuario.
 * Sirven para marcar "la usé hoy" sin depender de zonas horarias.
 */

export const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function keyToUTC(key: string): number {
  const [year, month, day] = key.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((keyToUTC(to) - keyToUTC(from)) / DAY_MS);
}

export function addDays(key: string, days: number): string {
  const date = new Date(keyToUTC(key) + days * DAY_MS);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function plural(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/** "hoy", "ayer", "hace 3 días", "hace 2 semanas"… */
export function describeDaysAgo(key: string, today: string): string {
  const days = daysBetween(key, today);
  if (days <= 0) return "hoy";
  if (days === 1) return "ayer";
  if (days < 7) return `hace ${days} días`;
  if (days < 30) return `hace ${plural(Math.floor(days / 7), "semana", "semanas")}`;
  if (days < 365) return `hace ${plural(Math.floor(days / 30), "mes", "meses")}`;
  return "hace más de un año";
}

const LONG_DATE = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", timeZone: "UTC" });
const SHORT_DATE = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** "1 de diciembre" */
export function formatDayMonth(key: string): string {
  return LONG_DATE.format(keyToUTC(key));
}

/** "1 dic 2026" */
export function formatShortDate(key: string): string {
  return SHORT_DATE.format(keyToUTC(key)).replace(".", "");
}
