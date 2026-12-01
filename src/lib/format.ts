/** "$450" o "$37.50" (pesos mexicanos). */
export function formatMXN(amount: number): string {
  const cents = Math.round(amount * 100) % 100 !== 0;
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  }).format(amount);
}

/**
 * Tipo de cambio aproximado para mostrar costos de IA en pesos (1 dic 2026: 19.58, BCE vía Frankfurter).
 * Solo es una referencia: lo que se cobra es en dólares.
 */
export const USD_TO_MXN = 19.6;

/** "≈ $0.61 MXN" a partir de un costo en dólares. */
export function formatApproxMXN(usd: number): string {
  const mxn = usd * USD_TO_MXN;
  return `≈ $${mxn < 1 ? mxn.toFixed(2) : mxn.toFixed(1)} MXN`;
}

/** "1 prenda", "3 prendas" */
export function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
