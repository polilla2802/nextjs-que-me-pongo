/**
 * Prueba real del probador contra FASHN: una prenda en modo rápido (1 crédito ≈ US$0.075).
 * No corre en `npm test`:
 *
 *   TEST_TRYON=1 TEST_TRYON_MODEL=persona.jpg TEST_TRYON_GARMENT=prenda.jpg TEST_TRYON_OUT=resultado.jpg npm run test:ai
 */
import { readFile, writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { runFashn } from "@/lib/server/fashn";

const enabled = Boolean(process.env.TEST_TRYON && process.env.FASHN_API_KEY && process.env.TEST_TRYON_MODEL && process.env.TEST_TRYON_GARMENT);

async function dataUri(file: string): Promise<string> {
  const type = /\.png$/i.test(file) ? "image/png" : "image/jpeg";
  return `data:${type};base64,${(await readFile(file)).toString("base64")}`;
}

describe.skipIf(!enabled)("probador con FASHN (real)", () => {
  it(
    "pone una prenda sobre la foto y devuelve un JPEG en base64",
    async () => {
      const result = await runFashn({
        modelUri: await dataUri(process.env.TEST_TRYON_MODEL!),
        garmentUri: await dataUri(process.env.TEST_TRYON_GARMENT!),
        garment: { url: "local", category: "top", type: "sudadera", view: "espalda", printPlacement: "espalda" },
        mode: "fast",
      });
      if (process.env.TEST_TRYON_OUT) {
        await writeFile(process.env.TEST_TRYON_OUT, Buffer.from(result.image.slice(result.image.indexOf(",") + 1), "base64"));
        await writeFile(`${process.env.TEST_TRYON_OUT}.json`, JSON.stringify({ ...result, image: `${result.image.slice(0, 40)}…` }, null, 2));
      }
      expect(result.image).toMatch(/^data:image\/(jpeg|png);base64,/);
      expect(result.creditsUsed).toBeGreaterThan(0);
    },
    200_000,
  );
});
