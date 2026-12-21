import "server-only";
import type { AiDeclutter, DeclutterReplacement, DeclutterVerdict } from "@/lib/schemas/declutter";
import { MAX_DECLUTTER_GAPS } from "@/lib/schemas/declutter";
import { replaceAliases } from "./outfit-validation";
import type { CatalogEntry } from "./prompts/outfits";

function clip(text: string, max: number): string {
  const clean = text.trim().replace(/\s+/g, " ");
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/**
 * Deja lista la respuesta del estilista: solo candidatas reales (una vez cada una), destino solo si se depura,
 * textos sin ids y reemplazos con una búsqueda limpia para SHEIN, sin colores que la persona evita.
 */
export function sanitizeDeclutter(
  raw: AiDeclutter,
  ctx: {
    byAlias: ReadonlyMap<string, CatalogEntry>;
    candidateIds: ReadonlySet<string>;
    avoidColors: ReadonlyArray<string>;
  },
): { summary: string; items: DeclutterVerdict[]; gaps: DeclutterReplacement[] } {
  const text = (value: string, max: number) => clip(replaceAliases(value, ctx.byAlias), max);
  const replacement = (value: AiDeclutter["gaps"][number] | null): DeclutterReplacement | null => {
    if (!value || ctx.avoidColors.includes(value.colorFamily)) return null;
    const name = text(value.name, 80);
    if (!name) return null;
    const query = clip(value.searchQuery.replace(/["'«»“”]/g, " ").replace(/\b[pP]\d{1,4}\b/g, " "), 60) || clip(name, 60);
    return { name, type: value.type, colorFamily: value.colorFamily, searchQuery: query, why: text(value.why, 240) };
  };

  const items: DeclutterVerdict[] = [];
  const seen = new Set<string>();
  for (const item of raw.items) {
    const entry = ctx.byAlias.get(item.id.trim().toLowerCase());
    if (!entry || !ctx.candidateIds.has(entry.item.id) || seen.has(entry.item.id)) continue;
    seen.add(entry.item.id);
    const retire = item.verdict === "depurar";
    items.push({
      garmentId: entry.item.id,
      verdict: item.verdict,
      destination: retire ? (item.destination ?? "donar") : null,
      reason: text(item.reason, 320),
      replacement: retire ? replacement(item.replacement) : null,
    });
  }

  const names = new Set(items.flatMap((item) => (item.replacement ? [item.replacement.name.toLowerCase()] : [])));
  const gaps: DeclutterReplacement[] = [];
  for (const gap of raw.gaps) {
    const clean = replacement(gap);
    if (!clean || names.has(clean.name.toLowerCase())) continue;
    names.add(clean.name.toLowerCase());
    gaps.push(clean);
    if (gaps.length >= MAX_DECLUTTER_GAPS) break;
  }
  return { summary: text(raw.summary, 600), items, gaps };
}
