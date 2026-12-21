import { toAiCatalogItem } from "@/lib/cabina/catalog";
import { GARMENT_PARTNERS, scoreGarment } from "@/lib/cabina/garment-rules";
import type { RuleEntry } from "@/lib/cabina/outfit-rules";
import { daysBetween, describeDaysAgo, localDateKey } from "@/lib/dates";
import { COLOR_FAMILY_INFO, type ColorFamily } from "@/lib/schemas/enums";
import type { Garment } from "@/lib/schemas/garment";
import { outfitGarmentIds, type SavedOutfit } from "@/lib/schemas/outfit";
import { conditionScoreOf, isFlawed, isWornOut } from "@/lib/schemas/condition";
import { lastWornDate, timesWorn } from "./stats";

/**
 * Depuración del clóset, capa gratis (sin IA): marca las prendas que conviene revisar para donar, regalar, vender o
 * reciclar. Cada señal suma gravedad y lo que la protege (favorita, la usas, sale en tus outfits) la resta. Las que
 * pasan el umbral son candidatas; el estilista (Claude) las revisa después y propone con qué reemplazarlas.
 */

/** Días sin usarse a partir de los que una prenda se marca. */
export const UNUSED_LONG_DAYS = 180;
export const UNUSED_DAYS = 90;
/** Las prendas recién subidas no se juzgan por uso hasta cumplir estos días en el clóset. */
export const SETTLING_DAYS = 60;
/** Gravedad mínima para ser candidata. */
export const CANDIDATE_THRESHOLD = 2;
/** Cuántas candidatas revisa el estilista como máximo (las más graves). */
export const MAX_DECLUTTER_CANDIDATES = 15;
/** Días que no se vuelve a sugerir una prenda que elegiste conservar. */
export const KEEP_SNOOZE_DAYS = 90;

export type DeclutterSignal =
  | { kind: "vieja"; score: number | null }
  | { kind: "con_detalles"; score: number }
  | { kind: "sin_uso"; never: boolean; since: string }
  | { kind: "pocas_combinaciones"; matches: number }
  | { kind: "color_evitado"; colors: ColorFamily[] }
  | { kind: "repetida"; keepId: string; group: number };

export type DeclutterCandidate = {
  garmentId: string;
  signals: DeclutterSignal[];
  /** Lo que la protege, para explicarlo (y para que el estilista lo tome en cuenta). */
  protections: string[];
  severity: number;
  /** En cuántos outfits guardados aparece. */
  outfitCount: number;
};

export type DeclutterContext = {
  today: string;
  avoidColors: ReadonlyArray<ColorFamily>;
  favoriteColors: ReadonlyArray<ColorFamily>;
  outfits: ReadonlyArray<Pick<SavedOutfit, "items">>;
  /** Prendas que elegiste conservar y desde qué día (no se sugieren de nuevo por un tiempo). */
  kept?: Readonly<Record<string, string>>;
};

export type DeclutterAnalysis = {
  candidates: DeclutterCandidate[];
  /** ¿Marcas lo que usas? Si no, no se juzga por uso (todo saldría "sin usar"). */
  tracksWear: boolean;
  /** Prendas activas revisadas. */
  reviewed: number;
};

const SIGNAL_WEIGHT = {
  vieja: 3,
  /** Calificación 5 o 6: sola no basta, pero suma con lo demás. */
  con_detalles: 1,
  sin_uso_largo: 2.5,
  sin_uso: 1.5,
  sin_combinaciones: 3,
  una_combinacion: 2,
  color_evitado: 2,
  repetida: 1.5,
} as const;

const PROTECTION_WEIGHT = { favorita: 2, usada_reciente: 1.5, en_outfits: 1 } as const;

const NEUTRALS: ReadonlySet<ColorFamily> = new Set(["negro", "blanco", "gris", "caqui", "beige", "marron", "azul_marino"]);
/** Sin estado registrado se toma como una prenda en estado regular (entre usada y con detalles). */
const NO_CONDITION_SCORE = 7;

/** Qué tanto vale quedarse con una prenda frente a otra casi igual: estado (1 a 10), uso y si es favorita. */
function keepValue(garment: Garment): number {
  const condition = conditionScoreOf(garment) ?? NO_CONDITION_SCORE;
  return condition * 100 + Math.min(timesWorn(garment), 99) + (garment.favorite ? 50 : 0);
}

function createdKey(garment: Garment): string | null {
  return garment.createdAt ? localDateKey(garment.createdAt) : null;
}

/**
 * Prendas casi iguales (mismo tipo, color principal y estampado). De los básicos neutros lisos se vale tener dos;
 * de lo demás, uno. Devuelve, por prenda que sobra, la que conviene quedarse.
 */
function findDuplicates(garments: ReadonlyArray<Garment>): Map<string, { keepId: string; group: number }> {
  const groups = new Map<string, Garment[]>();
  for (const garment of garments) {
    const color = garment.colorFamilies[0];
    if (!color) continue;
    const key = `${garment.type}|${color}|${garment.pattern}`;
    groups.set(key, [...(groups.get(key) ?? []), garment]);
  }
  const extra = new Map<string, { keepId: string; group: number }>();
  for (const group of groups.values()) {
    const first = group[0];
    const basic = NEUTRALS.has(first.colorFamilies[0]) && (first.pattern === "liso" || first.pattern === "mezclilla");
    const allowed = basic ? 2 : 1;
    if (group.length <= allowed) continue;
    const ranked = [...group].sort((a, b) => keepValue(b) - keepValue(a) || (a.id < b.id ? -1 : 1));
    for (const garment of ranked.slice(allowed)) extra.set(garment.id, { keepId: ranked[0].id, group: group.length });
  }
  return extra;
}

/** Revisa el clóset activo (sin archivadas ni depuradas; lo de la lavandería sí cuenta) y marca candidatas. */
export function analyzeDeclutter(garments: ReadonlyArray<Garment>, context: DeclutterContext): DeclutterAnalysis {
  const active = garments.filter((garment) => !garment.archived && !garment.retired);
  const { today } = context;
  const tracksWear = active.some((garment) => {
    const last = lastWornDate(garment);
    return last != null && daysBetween(last, today) <= 60;
  });
  const entries: RuleEntry[] = active.map((garment) => ({ item: toAiCatalogItem(garment), category: garment.category }));
  const entryById = new Map(entries.map((entry) => [entry.item.id, entry]));
  const outfitCounts = new Map<string, number>();
  for (const outfit of context.outfits) {
    for (const id of new Set(outfitGarmentIds(outfit.items))) outfitCounts.set(id, (outfitCounts.get(id) ?? 0) + 1);
  }
  const duplicates = findDuplicates(active);
  const profile = { favoriteColors: [...context.favoriteColors], avoidColors: [...context.avoidColors] };

  const candidates: DeclutterCandidate[] = [];
  for (const garment of active) {
    const keptOn = context.kept?.[garment.id];
    if (keptOn && daysBetween(keptOn, today) < KEEP_SNOOZE_DAYS) continue;

    const signals: DeclutterSignal[] = [];
    let severity = 0;
    const wornOut = isWornOut(garment);
    if (wornOut) {
      signals.push({ kind: "vieja", score: garment.conditionScore });
      severity += SIGNAL_WEIGHT.vieja;
    } else if (isFlawed(garment)) {
      signals.push({ kind: "con_detalles", score: conditionScoreOf(garment)! });
      severity += SIGNAL_WEIGHT.con_detalles;
    }

    const created = createdKey(garment);
    const settled = created == null || daysBetween(created, today) >= SETTLING_DAYS;
    const last = lastWornDate(garment);
    if (tracksWear && settled) {
      const since = last ?? created;
      const idle = since ? daysBetween(since, today) : Number.POSITIVE_INFINITY;
      if (idle >= UNUSED_DAYS && since) {
        signals.push({ kind: "sin_uso", never: last == null, since });
        severity += idle >= UNUSED_LONG_DAYS || last == null ? SIGNAL_WEIGHT.sin_uso_largo : SIGNAL_WEIGHT.sin_uso;
      }
    }

    // Con cuántas prendas arma un outfit. Solo se juzga si el clóset tiene de dónde elegir (3 o más compañeras
    // posibles): si tienes un solo pantalón, el problema es el clóset, no la camisa.
    if (garment.category !== "accessory") {
      const entry = entryById.get(garment.id)!;
      const pool = entries.filter(
        (other) => other.item.id !== garment.id && GARMENT_PARTNERS[garment.category].base.includes(other.category),
      ).length;
      if (pool >= 3) {
        const { baseMatches } = scoreGarment(entry, entries, profile);
        if (baseMatches <= 1) {
          signals.push({ kind: "pocas_combinaciones", matches: baseMatches });
          severity += baseMatches === 0 ? SIGNAL_WEIGHT.sin_combinaciones : SIGNAL_WEIGHT.una_combinacion;
        }
      }
    }

    const avoided = garment.colorFamilies.filter((family) => context.avoidColors.includes(family));
    if (avoided.length) {
      signals.push({ kind: "color_evitado", colors: avoided });
      severity += SIGNAL_WEIGHT.color_evitado;
    }

    const duplicate = duplicates.get(garment.id);
    if (duplicate) {
      signals.push({ kind: "repetida", keepId: duplicate.keepId, group: duplicate.group });
      severity += SIGNAL_WEIGHT.repetida;
    }

    if (!signals.length) continue;

    const protections: string[] = [];
    const outfitCount = outfitCounts.get(garment.id) ?? 0;
    if (garment.favorite) {
      protections.push("Es de tus favoritas");
      severity -= PROTECTION_WEIGHT.favorita;
    }
    if (last && daysBetween(last, today) <= 30) {
      protections.push(`La usaste ${describeDaysAgo(last, today)}`);
      severity -= PROTECTION_WEIGHT.usada_reciente;
    }
    if (outfitCount >= 2) {
      protections.push(`Sale en ${outfitCount} de tus outfits guardados`);
      severity -= PROTECTION_WEIGHT.en_outfits;
    }
    // Una prenda gastada (vieja o 4/10 o menos) siempre se revisa, aunque la uses mucho: justo esa conviene reemplazar por una igual en buen
    // estado. Lo que la protege va al estilista para que lo tome en cuenta.
    if (wornOut) severity = Math.max(severity, CANDIDATE_THRESHOLD);
    if (severity < CANDIDATE_THRESHOLD) continue;
    candidates.push({ garmentId: garment.id, signals, protections, severity: Math.round(severity * 10) / 10, outfitCount });
  }

  candidates.sort((a, b) => b.severity - a.severity || (a.garmentId < b.garmentId ? -1 : 1));
  return { candidates, tracksWear, reviewed: active.length };
}

/** Una señal en pocas palabras, para la tarjeta y para el estilista. */
export function describeSignal(signal: DeclutterSignal, context: { today: string; nameOf: (id: string) => string }): string {
  switch (signal.kind) {
    case "vieja":
      return signal.score != null ? `Está gastada (le pusiste ${signal.score}/10)` : "Está vieja o gastada";
    case "con_detalles":
      return `Tiene detalles que se notan (le pusiste ${signal.score}/10)`;
    case "sin_uso":
      return signal.never
        ? `Nunca la has usado (la subiste ${describeDaysAgo(signal.since, context.today)})`
        : `No la usas desde ${describeDaysAgo(signal.since, context.today)}`;
    case "pocas_combinaciones":
      return signal.matches === 0 ? "No combina con nada de tu clóset" : "Solo combina con una prenda de tu clóset";
    case "color_evitado":
      return `Es de un color que evitas (${signal.colors.map((color) => COLOR_FAMILY_INFO[color].label.toLowerCase()).join(", ")})`;
    case "repetida":
      return `Tienes ${signal.group} casi iguales; te conviene más ${context.nameOf(signal.keepId)}`;
  }
}

/** Etiqueta corta de cada señal (chips). */
export const SIGNAL_LABELS: Readonly<Record<DeclutterSignal["kind"], string>> = {
  vieja: "Gastada",
  con_detalles: "Con detalles",
  sin_uso: "Sin usar",
  pocas_combinaciones: "Combina poco",
  color_evitado: "Color que evitas",
  repetida: "Repetida",
};

/** Las candidatas que se mandan al estilista: las más graves, con sus señales y protecciones en texto. */
export function candidatesForStylist(
  analysis: DeclutterAnalysis,
  context: { today: string; nameOf: (id: string) => string },
): Array<{ id: string; signals: string[] }> {
  return analysis.candidates.slice(0, MAX_DECLUTTER_CANDIDATES).map((candidate) => ({
    id: candidate.garmentId,
    signals: [...candidate.signals.map((signal) => describeSignal(signal, context)), ...candidate.protections].slice(0, 6),
  }));
}

/** Para el buscador de SHEIN: "Reemplazar: camisa oxford blanca, jeans negros rectos". */
export function goalFromReplacements(names: ReadonlyArray<string>, maxLength: number): string {
  const list = names.map((name) => name.trim()).filter(Boolean);
  return list.length ? `Reemplazar lo que voy a donar: ${list.join(", ")}`.slice(0, maxLength) : "";
}
