import "server-only";
import type { GarmentAnalysisRequest } from "@/lib/schemas/api";
import { GARMENT_TYPES } from "@/lib/schemas/enums";
import { garmentTagsSchema, type GarmentTags } from "@/lib/schemas/garment";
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

/** Limpia la ficha: categoría coherente con el tipo, sin duplicados, longitudes y colores válidos. */
export function normalizeGarmentTags(tags: GarmentTags): GarmentTags {
  const colors = tags.colors
    .map((color) => ({ name: clip(color.name, 30), hex: color.hex.trim().toUpperCase() }))
    .filter((color) => HEX.test(color.hex))
    .slice(0, 4);
  return {
    ...tags,
    category: GARMENT_TYPES[tags.type],
    rejectionReason: tags.isGarment ? null : clip(tags.rejectionReason ?? "No parece una prenda.", 200),
    name: clip(tags.name, 60),
    colors,
    colorFamilies: unique(tags.colorFamilies).slice(0, 3),
    seasons: unique(tags.seasons),
    occasions: unique(tags.occasions),
    styles: unique(tags.styles).slice(0, 3),
    material: tags.material ? clip(tags.material, 40) : null,
    description: clip(tags.description, 280),
  };
}

/** Etiqueta la foto de una prenda con Claude. */
export async function analyzeGarmentImage(
  input: GarmentAnalysisRequest,
): Promise<{ tags: GarmentTags; usage: ClaudeUsage }> {
  const { data, usage } = await parseWithClaude({
    model: CLAUDE_TAG_MODEL,
    system: GARMENT_ANALYSIS_SYSTEM,
    schema: garmentTagsSchema,
    effort: "low",
    content: [
      { type: "image", source: { type: "base64", media_type: input.mediaType, data: input.imageBase64 } },
      { type: "text", text: "Cataloga esta prenda." },
    ],
  });
  console.info(
    `[claude] garment-analysis ${usage.model} in=${usage.inputTokens} out=${usage.outputTokens} ≈ US$${usage.estimatedUSD?.toFixed(5) ?? "?"}`,
  );
  return { tags: normalizeGarmentTags(data), usage };
}
