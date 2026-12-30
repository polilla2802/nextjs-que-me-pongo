import "server-only";
import { bannedForOccasion } from "@/lib/cabina/outfit-rules";
import type { GarmentAnalysisRequest, GarmentAnalysisTags } from "@/lib/schemas/api";
import { GARMENT_TYPES } from "@/lib/schemas/enums";
import { garmentTagsSchema, guessNextView, type GarmentTags, type PhotoView } from "@/lib/schemas/garment";
import { CLAUDE_TAG_MODEL, parseWithClaude, type ClaudeUsage } from "./anthropic";
import { GARMENT_ANALYSIS_SYSTEM } from "./prompts/garment-analysis";

const HEX = /^#[0-9A-F]{6}$/;

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function clip(text: string, max: number): string {
  const clean = text.trim().replace(/\s+/g, " ");
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/** Una vista por foto: si la IA mandó de menos se suponen las que faltan (frente, espalda, detalle); de más se recortan. */
function viewsFor(views: ReadonlyArray<PhotoView>, photoCount: number): PhotoView[] {
  const result = views.slice(0, photoCount);
  while (result.length < photoCount) result.push(guessNextView(result));
  return result;
}

/**
 * Limpia la ficha: categoría coherente con el tipo, sin duplicados, longitudes y colores válidos, una vista por foto
 * y sin ocasiones a las que su tipo no puede ir (unos pants nunca son para el trabajo).
 */
export function normalizeGarmentTags(tags: GarmentTags, photoCount = Math.max(1, tags.photoViews.length)): GarmentAnalysisTags {
  const colors = tags.colors
    .map((color) => ({ name: clip(color.name, 30), hex: color.hex.trim().toUpperCase() }))
    .filter((color) => HEX.test(color.hex))
    .slice(0, 4);
  const photoViews = viewsFor(tags.photoViews, Math.max(1, photoCount));
  return {
    ...tags,
    category: GARMENT_TYPES[tags.type],
    rejectionReason: tags.isGarment ? null : clip(tags.rejectionReason ?? "No parece una prenda.", 200),
    name: clip(tags.name, 60),
    colors,
    colorFamilies: unique(tags.colorFamilies).slice(0, 3),
    seasons: unique(tags.seasons),
    occasions: unique(tags.occasions).filter((occasion) => !bannedForOccasion(tags, occasion)),
    styles: unique(tags.styles).slice(0, 3),
    material: tags.material ? clip(tags.material, 40) : null,
    photoViews,
    photoView: photoViews[0],
    description: clip(tags.description, 280),
  };
}

/** Lo que va antes de cada foto y al final, para que la IA sepa cuál es cuál. */
export function photoLabel(index: number, total: number): string {
  if (total === 1) return "Foto de la prenda:";
  return index === 0 ? `Foto 1 de ${total} (la principal):` : `Foto ${index + 1} de ${total}:`;
}

export function analysisInstruction(total: number): string {
  return total === 1
    ? "Cataloga esta prenda."
    : `Son ${total} fotos de la MISMA prenda (por ejemplo, el frente, la espalda o un detalle). Cataloga la prenda con lo que se ve en todas y pon en photoViews la vista de cada foto, en orden.`;
}

/** Etiqueta una prenda con Claude viendo todas sus fotos (la principal primero). */
export async function analyzeGarmentImages(
  input: GarmentAnalysisRequest,
): Promise<{ tags: GarmentAnalysisTags; usage: ClaudeUsage }> {
  const total = input.images.length;
  const { data, usage } = await parseWithClaude({
    model: CLAUDE_TAG_MODEL,
    system: GARMENT_ANALYSIS_SYSTEM,
    schema: garmentTagsSchema,
    effort: "low",
    content: [
      ...input.images.flatMap((image, index) => [
        { type: "text" as const, text: photoLabel(index, total) },
        { type: "image" as const, source: { type: "base64" as const, media_type: image.mediaType, data: image.base64 } },
      ]),
      { type: "text", text: analysisInstruction(total) },
    ],
  });
  console.info(
    `[claude] garment-analysis ${usage.model} fotos=${total} in=${usage.inputTokens} out=${usage.outputTokens} ≈ US$${usage.estimatedUSD?.toFixed(5) ?? "?"}`,
  );
  return { tags: normalizeGarmentTags(data, total), usage };
}
