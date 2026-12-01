/**
 * Prueba real contra Claude (con Haiku 5.5, menos de US$0.001 por foto). No corre en `npm test`.
 *
 *   TEST_GARMENT_IMAGE=/ruta/prenda.jpg npm run test:ai
 *   (opcional) EXPECT_TYPE=sudadera para exigir el tipo detectado
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { GarmentAnalysisRequest } from "@/lib/schemas/api";
import { garmentTagsSchema } from "@/lib/schemas/garment";
import { analyzeGarmentImage } from "@/lib/server/garment-analysis";

const imagePath = process.env.TEST_GARMENT_IMAGE;
const MEDIA_TYPES: Record<string, GarmentAnalysisRequest["mediaType"]> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

describe.skipIf(!imagePath || !process.env.ANTHROPIC_API_KEY)("etiquetado con Claude (real)", () => {
  it(
    "devuelve una ficha válida para la foto",
    async () => {
      const mediaType = MEDIA_TYPES[path.extname(imagePath!).toLowerCase()];
      expect(mediaType, "usa una imagen jpg, png o webp").toBeDefined();
      const bytes = await readFile(imagePath!);

      const started = performance.now();
      const { tags, usage } = await analyzeGarmentImage({ imageBase64: bytes.toString("base64"), mediaType });
      const seconds = ((performance.now() - started) / 1000).toFixed(1);

      console.log(JSON.stringify(tags, null, 2));
      console.log(
        `modelo=${usage.model} entrada=${usage.inputTokens} salida=${usage.outputTokens} ` +
          `cache(leído/escrito)=${usage.cacheReadTokens}/${usage.cacheWriteTokens} ≈ US$${usage.estimatedUSD?.toFixed(5) ?? "?"} · ${seconds} s`,
      );
      // Vitest puede ocultar la consola; con TEST_AI_REPORT se guarda el resultado en un archivo.
      if (process.env.TEST_AI_REPORT) {
        await writeFile(process.env.TEST_AI_REPORT, JSON.stringify({ tags, usage, seconds: Number(seconds) }, null, 2));
      }

      expect(garmentTagsSchema.safeParse(tags).success).toBe(true);
      expect(tags.isGarment).toBe(true);
      if (process.env.EXPECT_TYPE) expect(tags.type).toBe(process.env.EXPECT_TYPE);
    },
    90_000,
  );
});
