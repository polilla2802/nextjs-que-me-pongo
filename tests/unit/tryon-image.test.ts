import { describe, expect, it } from "vitest";
import { isBlankImage, signatureFromPixels } from "@/lib/client/image";

/** Pixeles RGBA de prueba. */
function pixels(count: number, pixel: (index: number) => [number, number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(count * 4);
  for (let index = 0; index < count; index++) data.set(pixel(index), index * 4);
  return data;
}

describe("la foto del probador en blanco", () => {
  it("una imagen toda blanca o toda negra es de un solo color, aunque traiga el ruido del JPEG", () => {
    expect(isBlankImage(signatureFromPixels(pixels(1024, () => [255, 255, 255, 255])))).toBe(true);
    expect(isBlankImage(signatureFromPixels(pixels(1024, () => [0, 0, 0, 255])))).toBe(true);
    const noisy = pixels(1024, (index) => {
      const value = 250 + (index % 5);
      return [value, value, value, 255];
    });
    expect(isBlankImage(signatureFromPixels(noisy))).toBe(true);
  });

  it("una foto de verdad no, aunque casi todo sea fondo blanco", () => {
    // 85% de pared blanca y una persona con ropa oscura.
    const photo = pixels(1024, (index) => (index % 100 < 15 ? [40, 50, 70, 255] : [255, 255, 255, 255]));
    const signature = signatureFromPixels(photo);
    expect(signature.drawn).toBe(true);
    expect(signature.stdev).toBeGreaterThan(50);
    expect(isBlankImage(signature)).toBe(false);
  });

  it("si el navegador no la dibujó (pixeles transparentes), no se sabe cómo es y no cuenta como en blanco", () => {
    const signature = signatureFromPixels(pixels(1024, () => [0, 0, 0, 0]));
    expect(signature.drawn).toBe(false);
    expect(isBlankImage(signature)).toBe(false);
    // Basta un pixel sin dibujar para no fiarse de la muestra.
    expect(signatureFromPixels(pixels(4, (index) => (index === 3 ? [255, 255, 255, 0] : [255, 255, 255, 255]))).drawn).toBe(false);
    expect(signatureFromPixels(new Uint8ClampedArray(0)).drawn).toBe(false);
  });
});
