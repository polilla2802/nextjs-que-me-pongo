/**
 * Prueba real del probador contra FASHN: una prenda en modo rápido (1 crédito ≈ US$0.075).
 * Inicia el trabajo y consulta su estado cada 2 s, como la app. No corre en `npm test`:
 *
 *   TEST_TRYON=1 TEST_TRYON_MODEL=persona.jpg TEST_TRYON_GARMENT=prenda.jpg TEST_TRYON_OUT=resultado.jpg npm run test:ai
 */
import { readFile, writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { fashnPredictionStatus, startFashnPrediction } from "@/lib/server/fashn";

const enabled = Boolean(process.env.TEST_TRYON && process.env.FASHN_API_KEY && process.env.TEST_TRYON_MODEL && process.env.TEST_TRYON_GARMENT);

async function dataUri(file: string): Promise<string> {
  const type = /\.png$/i.test(file) ? "image/png" : "image/jpeg";
  return `data:${type};base64,${(await readFile(file)).toString("base64")}`;
}

describe.skipIf(!enabled)("probador con FASHN (real)", () => {
  it(
    "inicia la prenda, consulta el estado hasta que termina y devuelve un JPEG en base64",
    async () => {
      const started = performance.now();
      const { predictionId } = await startFashnPrediction({
        modelUri: await dataUri(process.env.TEST_TRYON_MODEL!),
        garmentUri: await dataUri(process.env.TEST_TRYON_GARMENT!),
        garment: { url: "local", category: "top", type: "sudadera", view: "espalda", printPlacement: "espalda" },
        mode: "fast",
      });
      const startSeconds = (performance.now() - started) / 1000;

      const seen: string[] = [];
      let result = await fashnPredictionStatus(predictionId, "fast");
      while (result.status === "starting" || result.status === "in_queue" || result.status === "processing") {
        if (seen.at(-1) !== result.status) seen.push(result.status);
        await new Promise((resolve) => setTimeout(resolve, 2000));
        result = await fashnPredictionStatus(predictionId, "fast");
      }
      const totalSeconds = (performance.now() - started) / 1000;

      if (process.env.TEST_TRYON_OUT && result.status === "completed") {
        await writeFile(process.env.TEST_TRYON_OUT, Buffer.from(result.image.slice(result.image.indexOf(",") + 1), "base64"));
      }
      if (process.env.TEST_TRYON_OUT) {
        await writeFile(
          `${process.env.TEST_TRYON_OUT}.json`,
          JSON.stringify({ predictionId, estados: seen, final: result.status, creditsUsed: "creditsUsed" in result ? result.creditsUsed : null, startSeconds, totalSeconds }, null, 2),
        );
      }
      expect(result.status).toBe("completed");
      if (result.status === "completed") {
        expect(result.image).toMatch(/^data:image\/(jpeg|png);base64,/);
        expect(result.creditsUsed).toBeGreaterThan(0);
      }
    },
    400_000,
  );
});
