/**
 * Prueba real de las huellas de estilo con FashionSigLIP en Node (Transformers.js + ONNX Runtime).
 * La primera vez descarga ~205 MB de pesos a .cache/huggingface. La traducción usa Haiku (≈ US$0.0002).
 * No corre en `npm test`:
 *
 *   TEST_FASHION_SIGLIP=1 npm run test:ai -- fashion-embeddings
 *   (opcional) TEST_AI_REPORT=/ruta/reporte.json para guardar los valores
 */
import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { cosineSimilarity, decodeEmbedding } from "@/lib/embeddings";
import { embedEnglishText, embedImage, toEnglishFashionQuery } from "@/lib/server/fashion-embeddings";

/** La imagen de ejemplo del model card de Marqo (un hipopótamo con sombrero). */
const SAMPLE = "https://raw.githubusercontent.com/marqo-ai/marqo-FashionCLIP/main/docs/fashion-hippo.png";

function softmax(values: number[]): number[] {
  const max = Math.max(...values);
  const exps = values.map((value) => Math.exp(value - max));
  const sum = exps.reduce((total, value) => total + value, 0);
  return exps.map((value) => value / sum);
}

describe.skipIf(!process.env.TEST_FASHION_SIGLIP)("huellas de estilo con FashionSigLIP (real)", () => {
  it(
    "reproduce el ejemplo del model card y compara fotos parecidas",
    async () => {
      const response = await fetch(SAMPLE);
      const bytes = new Uint8Array(await response.arrayBuffer());
      const started = performance.now();
      const image = decodeEmbedding(await embedImage(bytes, "image/png"))!;
      const firstImageSeconds = (performance.now() - started) / 1000;

      const labels = ["a hat", "a t-shirt", "shoes"];
      const texts = await Promise.all(labels.map(async (label) => decodeEmbedding(await embedEnglishText(label))!));
      const cosines = texts.map((vector) => cosineSimilarity(image, vector));
      const probs = softmax(cosines.map((value) => 100 * value));

      // Variaciones de la misma foto (casi idénticas) y una imagen sin relación.
      const flipped = await sharp(bytes).flop().png().toBuffer();
      const cropped = await sharp(bytes).extract({ left: 40, top: 40, width: 400, height: 400 }).png().toBuffer();
      const blank = await sharp({ create: { width: 300, height: 300, channels: 3, background: "#3b6fd8" } }).png().toBuffer();
      const [flippedVector, croppedVector, blankVector] = await Promise.all(
        [flipped, cropped, blank].map(async (buffer) => decodeEmbedding(await embedImage(new Uint8Array(buffer), "image/png"))!),
      );
      const imageToImage = {
        flipped: cosineSimilarity(image, flippedVector),
        cropped: cosineSimilarity(image, croppedVector),
        blank: cosineSimilarity(image, blankVector),
      };

      let spanish: { query: string; cosine: number } | null = null;
      if (process.env.ANTHROPIC_API_KEY) {
        const query = await toEnglishFashionQuery("un sombrero para el sol");
        spanish = { query, cosine: cosineSimilarity(image, decodeEmbedding(await embedEnglishText(query))!) };
      }

      const report = { probs, cosines, imageToImage, spanish, firstImageSeconds, dims: image.length };
      if (process.env.TEST_AI_REPORT) await writeFile(process.env.TEST_AI_REPORT, JSON.stringify(report, null, 2));
      console.log(JSON.stringify(report));

      expect(image.length).toBe(768);
      // Model card (sin cuantizar): [0.986, 0.008, 0.006]. Con q8 debe dar el mismo orden y un "a hat" muy claro.
      expect(probs[0]).toBeGreaterThan(0.9);
      expect(imageToImage.flipped).toBeGreaterThan(imageToImage.blank);
      expect(imageToImage.cropped).toBeGreaterThan(imageToImage.blank);
      if (spanish) expect(spanish.cosine).toBeGreaterThan(cosines[1]);
    },
    600_000,
  );
});
