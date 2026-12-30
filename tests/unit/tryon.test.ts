import { afterEach, describe, expect, it, vi } from "vitest";
import type { OutfitItems } from "@/lib/schemas/outfit";
import {
  estimateTryOnCredits,
  groupTryOnsByOutfit,
  monthlySpend,
  optionalTryOnSlots,
  parseTryOn,
  tryOnMatchesOutfit,
  tryOnSequence,
  tryOnStatusRequestSchema,
  tryOnStepRequestSchema,
} from "@/lib/schemas/tryon";
import { buildFashnParams, mapFashnStatus, ownStoragePath, signPrediction, tryOnPrompt, verifyPrediction } from "@/lib/server/fashn";

const BUCKET = "mi-proyecto.firebasestorage.app";
const url = (path: string, host = "firebasestorage.googleapis.com", bucket = BUCKET) =>
  `https://${host}/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=abc`;

describe("orden y costo del try-on", () => {
  const items = { top: "t", bottom: "b", outerwear: "o", footwear: "f", headwear: "h", accessories: ["a"] };

  it("pone la base siempre y lo opcional solo si se elige, en orden", () => {
    expect(tryOnSequence(items, new Set()).map((piece) => piece.slot)).toEqual(["top", "bottom"]);
    expect(tryOnSequence(items, new Set(["footwear", "outerwear"])).map((piece) => piece.slot)).toEqual(["top", "bottom", "outerwear", "footwear"]);
    expect(tryOnSequence({ onepiece: "v", headwear: "h", accessories: [] }, new Set(["headwear"])).map((piece) => piece.id)).toEqual(["v", "h"]);
    expect(optionalTryOnSlots(items)).toEqual(["headwear", "outerwear", "footwear"]);
  });

  it("créditos por prenda según la calidad", () => {
    expect(estimateTryOnCredits("balanced", 2)).toBe(4);
    expect(estimateTryOnCredits("fast", 3)).toBe(3);
  });

  it("gasto del mes", () => {
    const records = [
      { creditsUsed: 4, costUSD: 0.3, createdAt: new Date(2026, 11, 1) },
      { creditsUsed: 2, costUSD: 0.15, createdAt: new Date(2026, 11, 20) },
      { creditsUsed: 9, costUSD: 0.675, createdAt: new Date(2026, 10, 30) },
      { creditsUsed: 1, costUSD: 0.075, createdAt: null },
    ];
    expect(monthlySpend(records, "2026-12-05")).toEqual({ credits: 6, usd: 0.3 + 0.15, count: 2 });
  });

  it("lee try-ons guardados aunque falten campos", () => {
    const record = parseTryOn("x", {
      title: "Cita",
      image: { path: "p", url: "u", thumbPath: "tp", thumbUrl: "tu" },
      garmentIds: ["a", 3],
      mode: "inventado",
    });
    expect(record).toMatchObject({ id: "x", outfitId: null, garmentIds: ["a"], mode: "balanced", creditsUsed: 0, source: "cabina" });
    expect(parseTryOn("x", { title: "sin imagen" })).toBeNull();
  });

  it("agrupa los try-ons por outfit, del más nuevo al más viejo", () => {
    const image = { path: "p", url: "u", thumbPath: "tp", thumbUrl: "tu" };
    const records = [
      parseTryOn("viejo", { outfitId: "o1", image, createdAt: { toDate: () => new Date(2026, 11, 1) } })!,
      parseTryOn("nuevo", { outfitId: "o1", image, createdAt: { toDate: () => new Date(2026, 11, 2) } })!,
      parseTryOn("otro", { outfitId: "o2", image, createdAt: { toDate: () => new Date(2026, 10, 1) } })!,
      parseTryOn("suelto", { image })!,
    ];
    const map = groupTryOnsByOutfit(records);
    expect(map.get("o1")?.map((record) => record.id)).toEqual(["nuevo", "viejo"]);
    expect(map.get("o2")?.map((record) => record.id)).toEqual(["otro"]);
    expect(map.size).toBe(2);
  });

  it("una foto queda desactualizada si se agrega, quita o cambia cualquier prenda del outfit", () => {
    const outfit = { top: "t", bottom: "b", footwear: "f", accessories: ["reloj"] };
    const photoOf = (items: OutfitItems) => ({ items, garmentIds: ["t", "b"] });
    // Al día: las mismas prendas, aunque el calzado no se haya probado (es opcional al probar).
    expect(tryOnMatchesOutfit(photoOf(outfit), outfit)).toBe(true);
    // Después de la foto se agregó el calzado o un accesorio, aunque no salgan en la foto.
    expect(tryOnMatchesOutfit(photoOf({ top: "t", bottom: "b", accessories: ["reloj"] }), outfit)).toBe(false);
    expect(tryOnMatchesOutfit(photoOf({ top: "t", bottom: "b", footwear: "f", accessories: [] }), outfit)).toBe(false);
    // Se quitó la chamarra o se cambió la playera.
    expect(tryOnMatchesOutfit(photoOf({ ...outfit, outerwear: "chamarra" }), outfit)).toBe(false);
    expect(tryOnMatchesOutfit(photoOf({ ...outfit, top: "t-vieja" }), outfit)).toBe(false);
    // Si se deshace la edición, vuelve a estar al día.
    expect(tryOnMatchesOutfit(photoOf({ bottom: "b", accessories: ["reloj"], footwear: "f", top: "t" }), outfit)).toBe(true);
  });

  it("un registro sin las prendas del outfit se juzga por las que se probaron", () => {
    const outfit = { top: "t", bottom: "b", footwear: "f", accessories: [] };
    const none = { accessories: [] };
    expect(tryOnMatchesOutfit({ items: none, garmentIds: ["t", "b"] }, outfit)).toBe(true);
    expect(tryOnMatchesOutfit({ items: none, garmentIds: ["t-vieja", "b"] }, outfit)).toBe(false);
    expect(tryOnMatchesOutfit({ items: none, garmentIds: ["t", "b", "chamarra"] }, outfit)).toBe(false);
    // Ahora es vestido: la base actual no se probó.
    expect(tryOnMatchesOutfit({ items: none, garmentIds: [] }, { onepiece: "v", accessories: [] })).toBe(false);
  });

  it("la petición acepta la foto o el resultado anterior, y rechaza imágenes raras", () => {
    const garment = { url: url("users/u1/garments/g/p1.jpg"), category: "top", type: "playera", view: "frente", printPlacement: "ninguno" };
    expect(tryOnStepRequestSchema.safeParse({ model: { kind: "photo", url: url("users/u1/body/b.jpg") }, garment, mode: "fast" }).success).toBe(true);
    expect(
      tryOnStepRequestSchema.safeParse({ model: { kind: "previous", image: "data:image/jpeg;base64,AAAA" }, garment, mode: "balanced" }).success,
    ).toBe(true);
    expect(tryOnStepRequestSchema.safeParse({ model: { kind: "previous", image: "https://otro.com/x.jpg" }, garment, mode: "fast" }).success).toBe(false);
  });
});

describe("seguridad de las fotos que se mandan a FASHN", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("acepta solo fotos del bucket y de la carpeta del usuario", () => {
    expect(ownStoragePath(url("users/u1/garments/g/p1.jpg"), "u1", BUCKET)).toBe("users/u1/garments/g/p1.jpg");
    expect(() => ownStoragePath(url("users/otro/garments/g/p1.jpg"), "u1", BUCKET)).toThrow();
    expect(() => ownStoragePath(url("users/u1/../otro/x.jpg"), "u1", BUCKET)).toThrow();
    expect(() => ownStoragePath(url("users/u1/x.jpg", "evil.com"), "u1", BUCKET)).toThrow();
    expect(() => ownStoragePath(url("users/u1/x.jpg", undefined, "otro-bucket"), "u1", BUCKET)).toThrow();
    expect(() => ownStoragePath("no es url", "u1", BUCKET)).toThrow();
    expect(() => ownStoragePath(url("users/u1/x.jpg").replace("https:", "http:"), "u1", BUCKET)).toThrow();
  });

  it("solo en desarrollo con emuladores acepta el Storage local", () => {
    const local = `http://127.0.0.1:9199/v0/b/${BUCKET}/o/${encodeURIComponent("users/u1/x.jpg")}?alt=media`;
    expect(() => ownStoragePath(local, "u1", BUCKET)).toThrow();
    vi.stubEnv("NEXT_PUBLIC_USE_FIREBASE_EMULATORS", "true");
    expect(ownStoragePath(local, "u1", BUCKET)).toBe("users/u1/x.jpg");
  });
});

describe("instrucciones y parámetros para FASHN", () => {
  it("el prompt describe la prenda (nunca 'la foto del producto') y pide conservar la escena", () => {
    const keep = "Keep the person's face, pose, accessories and the background unchanged.";
    expect(tryOnPrompt({ category: "top", view: "espalda", printPlacement: "espalda" })).toBe(
      `The graphic is printed on the back of this garment; the front is plain with no print. ${keep}`,
    );
    expect(tryOnPrompt({ category: "outerwear", view: "frente", printPlacement: "ninguno" })).toBe(`Wear it open over the current top. ${keep}`);
    expect(tryOnPrompt({ category: "bottom", view: "frente", printPlacement: "ninguno" })).toBe(keep);
    // La guayabera, por fuera.
    expect(tryOnPrompt({ category: "top", type: "guayabera", view: "frente", printPlacement: "ninguno" })).toBe(
      `Wear it untucked, hanging loose over the waistband. ${keep}`,
    );
    expect(tryOnPrompt({ category: "top", type: "camisa", view: "frente", printPlacement: "ninguno" })).toBe(keep);
    for (const printPlacement of ["ninguno", "frente", "espalda", "frente_y_espalda", "manga", "otro"] as const) {
      expect(tryOnPrompt({ category: "top", view: "espalda", printPlacement })).not.toMatch(/product photo/i);
    }
  });

  it("tryon-max a 1k, JPEG en base64 y el modo elegido (incluido fast)", () => {
    const params = buildFashnParams({
      modelUri: "data:image/jpeg;base64,AAA",
      garmentUri: "data:image/jpeg;base64,BBB",
      garment: { url: "x", category: "top", type: "playera", view: "frente", printPlacement: "frente" },
      mode: "fast",
    });
    expect(params).toMatchObject({
      model_name: "tryon-max",
      inputs: {
        model_image: "data:image/jpeg;base64,AAA",
        product_image: "data:image/jpeg;base64,BBB",
        generation_mode: "fast",
        resolution: "1k",
        output_format: "jpeg",
        return_base64: true,
        prompt: "The graphic is printed on the front of this garment. Keep the person's face, pose, accessories and the background unchanged.",
      },
    });
  });
});

describe("iniciar y consultar en FASHN (sin peticiones largas)", () => {
  const secret = "secreto-de-prueba";

  it("solo quien inició la prenda puede consultarla", () => {
    const token = signPrediction("u1", "pred_123", secret);
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(verifyPrediction("u1", "pred_123", token, secret)).toBe(true);
    expect(verifyPrediction("otro", "pred_123", token, secret)).toBe(false);
    expect(verifyPrediction("u1", "pred_999", token, secret)).toBe(false);
    expect(verifyPrediction("u1", "pred_123", "ab", secret)).toBe(false);
    expect(tryOnStatusRequestSchema.safeParse({ predictionId: "pred_123", token, mode: "balanced" }).success).toBe(true);
    expect(tryOnStatusRequestSchema.safeParse({ predictionId: "../x", token, mode: "balanced" }).success).toBe(false);
  });

  it("mientras trabaja solo informa el estado", () => {
    for (const status of ["starting", "in_queue", "processing"] as const) {
      expect(mapFashnStatus({ status, output: null, error: null }, null, "balanced")).toEqual({ status });
    }
  });

  it("al terminar trae la imagen (normaliza jpg a jpeg) y los créditos del header", () => {
    const done = mapFashnStatus({ status: "completed", output: ["data:image/jpg;base64,AAAA"], error: null }, "2", "fast");
    expect(done).toEqual({ status: "completed", image: "data:image/jpeg;base64,AAAA", creditsUsed: 2 });
    // Sin header, los créditos del modo.
    expect(mapFashnStatus({ status: "completed", output: ["data:image/jpeg;base64,BBBB"], error: null }, null, "balanced")).toMatchObject({
      creditsUsed: 2,
    });
    expect(mapFashnStatus({ status: "completed", output: ["https://cdn.fashn.ai/x.jpg"], error: null }, "1", "fast")).toEqual({
      status: "completed-url",
      url: "https://cdn.fashn.ai/x.jpg",
      creditsUsed: 1,
    });
  });

  it("los fallos se explican en español", () => {
    const pose = mapFashnStatus({ status: "failed", output: null, error: { name: "PoseError", message: "x" } }, null, "balanced");
    expect(pose).toMatchObject({ status: "failed" });
    expect("message" in pose && pose.message).toMatch(/postura/);
    expect(mapFashnStatus({ status: "canceled", output: null, error: null }, null, "fast")).toMatchObject({ status: "failed" });
    expect(mapFashnStatus({ status: "completed", output: [], error: null }, null, "fast")).toMatchObject({ status: "failed" });
  });
});
