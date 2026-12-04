// Genera los íconos de la app: un gancho de ropa cuyo gancho es un signo de interrogación naranja.
// Uso: npm run icons (usa sharp, que ya viene con Next). Vuelve a correrlo si cambias el dibujo.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const INK = "#111111";
const ACCENT = "#E8552D";
const PAPER = "#FFFFFF";

/**
 * El dibujo en un lienzo de 512.
 * - rounded: fondo con esquinas redondeadas (favicon y el ícono normal).
 * - square: fondo completo; iOS y Android le ponen su propia forma.
 * - safe: encoge el dibujo al 80% para que quepa en la zona segura de los íconos "maskable".
 */
function svg({ rounded = false, safe = false } = {}) {
  const art = [
    // El gancho: la curva y el tallo de un signo de interrogación.
    `<path d="M206 172A50 50 0 1 1 281 215Q256 229 256 254V272" fill="none" stroke="${ACCENT}" stroke-width="30" stroke-linecap="round" stroke-linejoin="round"/>`,
    // El cuerpo del gancho.
    `<path d="M256 272L96 388H416Z" fill="none" stroke="${PAPER}" stroke-width="28" stroke-linejoin="round"/>`,
  ].join("");
  const content = safe ? `<g transform="translate(256 256) scale(0.8) translate(-256 -256)">${art}</g>` : art;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512"${rounded ? ' rx="96"' : ""} fill="${INK}"/>${content}</svg>`;
}

async function png(source, size) {
  // Se dibuja grande y se reduce, para que los íconos chicos salgan suaves.
  return sharp(Buffer.from(source), { density: 288 }).resize(size, size).png().toBuffer();
}

/** Un .ico con PNG adentro (lo leen todos los navegadores actuales). */
function ico(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = 6 + images.length * 16;
  for (const { size, data } of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += data.length;
  }
  return Buffer.concat([header, ...entries, ...images.map((image) => image.data)]);
}

async function write(path, data) {
  const target = join(ROOT, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, data);
  console.log(`listo ${path}`);
}

const rounded = svg({ rounded: true });
const square = svg();
const maskable = svg({ safe: true });

await write("src/app/icon.svg", `${rounded}\n`);
await write("src/app/favicon.ico", ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(rounded, size) })))));
await write("src/app/apple-icon.png", await png(square, 180));
await write("public/icons/icon-192.png", await png(rounded, 192));
await write("public/icons/icon-512.png", await png(rounded, 512));
await write("public/icons/icon-maskable-512.png", await png(maskable, 512));
