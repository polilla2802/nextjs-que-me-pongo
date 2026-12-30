/**
 * Prueba real contra Claude (con Haiku 5.5, menos de US$0.001 por prenda). No corre en `npm test`.
 *
 *   TEST_GARMENT_IMAGE=/ruta/frente.jpg npm run test:ai
 *   TEST_GARMENT_IMAGE=/ruta/frente.jpg,/ruta/espalda.jpg npm run test:ai   (varias fotos de la misma prenda)
 *   (opcional) EXPECT_TYPE=sudadera para exigir el tipo detectado
 *   (opcional) EXPECT_PRINT=espalda para exigir dónde va el estampado
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { IMAGE_MEDIA_TYPES } from "@/lib/schemas/api";
import { garmentTagsSchema } from "@/lib/schemas/garment";
import { analyzeGarmentImages } from "@/lib/server/garment-analysis";

const imagePaths = (process.env.TEST_GARMENT_IMAGE ?? "")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);
const MEDIA_TYPES: Record<string, (typeof IMAGE_MEDIA_TYPES)[number]> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

describe.skipIf(!imagePaths.length || !process.env.ANTHROPIC_API_KEY)("etiquetado con Claude (real)", () => {
  it(
    "devuelve una ficha válida para las fotos de la prenda",
    async () => {
      const images = await Promise.all(
        imagePaths.map(async (imagePath) => {
          const mediaType = MEDIA_TYPES[path.extname(imagePath).toLowerCase()];
          expect(mediaType, "usa imágenes jpg, png o webp").toBeDefined();
          return { base64: (await readFile(imagePath)).toString("base64"), mediaType };
        }),
      );

      const started = performance.now();
      const { tags, usage } = await analyzeGarmentImages({ images });
      const seconds = ((performance.now() - started) / 1000).toFixed(1);

      console.log(JSON.stringify(tags, null, 2));
      console.log(
        `fotos=${images.length} modelo=${usage.model} entrada=${usage.inputTokens} salida=${usage.outputTokens} ` +
          `cache(leído/escrito)=${usage.cacheReadTokens}/${usage.cacheWriteTokens} ≈ US$${usage.estimatedUSD?.toFixed(5) ?? "?"} · ${seconds} s`,
      );
      // Vitest puede ocultar la consola; con TEST_AI_REPORT se guarda el resultado en un archivo.
      if (process.env.TEST_AI_REPORT) {
        await writeFile(process.env.TEST_AI_REPORT, JSON.stringify({ tags, usage, seconds: Number(seconds) }, null, 2));
      }

      expect(garmentTagsSchema.safeParse(tags).success).toBe(true);
      expect(tags.isGarment).toBe(true);
      expect(tags.photoViews).toHaveLength(images.length);
      if (process.env.EXPECT_TYPE) expect(tags.type).toBe(process.env.EXPECT_TYPE);
      if (process.env.EXPECT_PRINT) expect(tags.printPlacement).toBe(process.env.EXPECT_PRINT);
    },
    90_000,
  );
});
