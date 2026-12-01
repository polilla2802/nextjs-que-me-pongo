#!/usr/bin/env node
/**
 * Prueba de try-on con FASHN.
 *
 * Corre una o varias configuraciones (modelo / modo / resolución) con la misma
 * foto de persona y la misma prenda. Para cada una mide los créditos cobrados
 * (header `x-fashn-credits-used`), el costo en USD y MXN y la latencia, y guarda
 * la imagen resultante.
 *
 * Uso:
 *   npm run fashn:test -- --model persona.jpg --garment prenda.png --out ./salida \
 *     [--configs v16-quality,max-fast-1k,max-balanced-1k] \
 *     [--category tops] [--prompt "instrucciones para tryon-max"] [--dry-run]
 *
 * Privacidad: las imágenes se mandan como data URI (base64) y se pide
 * `return_base64`, así FASHN no deja la entrada ni la salida en su CDN.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import Fashn, { APIError } from "fashn";

const USD_PER_CREDIT = Number(process.env.FASHN_USD_PER_CREDIT ?? "0.075");
const FALLBACK_USD_MXN = Number(process.env.USD_MXN_RATE ?? "17.5");
const DEFAULT_CONFIGS = "v16-quality,max-fast-1k,max-balanced-1k";

const MIME_BY_EXT = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

/** Créditos esperados según la tabla de la documentación de FASHN. */
const CONFIGS = {
  "v16-performance": { label: "tryon-v1.6 · performance", expectedCredits: 1, build: v16("performance") },
  "v16-balanced": { label: "tryon-v1.6 · balanced", expectedCredits: 1, build: v16("balanced") },
  "v16-quality": { label: "tryon-v1.6 · quality", expectedCredits: 1, build: v16("quality") },
  "max-fast-1k": { label: "tryon-max · fast · 1k", expectedCredits: 1, build: max("fast", "1k") },
  "max-balanced-1k": { label: "tryon-max · balanced · 1k", expectedCredits: 2, build: max("balanced", "1k") },
  "max-quality-1k": { label: "tryon-max · quality · 1k", expectedCredits: 3, build: max("quality", "1k") },
  "max-balanced-2k": { label: "tryon-max · balanced · 2k", expectedCredits: 3, build: max("balanced", "2k") },
  "max-quality-2k": { label: "tryon-max · quality · 2k", expectedCredits: 4, build: max("quality", "2k") },
  "max-quality-4k": { label: "tryon-max · quality · 4k", expectedCredits: 5, build: max("quality", "4k") },
};

function v16(mode) {
  return ({ modelImage, garmentImage, category }) => ({
    model_name: "tryon-v1.6",
    inputs: {
      model_image: modelImage,
      garment_image: garmentImage,
      category,
      mode,
      output_format: "jpeg",
      return_base64: true,
    },
  });
}

function max(generationMode, resolution) {
  return ({ modelImage, garmentImage, prompt }) => ({
    model_name: "tryon-max",
    inputs: {
      model_image: modelImage,
      product_image: garmentImage,
      generation_mode: generationMode,
      resolution,
      ...(prompt ? { prompt } : {}),
      output_format: "jpeg",
      return_base64: true,
    },
  });
}

function usage(message) {
  if (message) console.error(`Error: ${message}\n`);
  console.error(
    [
      "Uso: npm run fashn:test -- --model <foto> --garment <prenda> --out <carpeta>",
      `       [--configs ${DEFAULT_CONFIGS}] [--category tops|bottoms|one-pieces|auto]`,
      '       [--prompt "texto para tryon-max"] [--dry-run]',
      "",
      `Configuraciones disponibles: ${Object.keys(CONFIGS).join(", ")}`,
    ].join("\n"),
  );
  process.exit(1);
}

async function toDataUri(file) {
  const mime = MIME_BY_EXT[path.extname(file).toLowerCase()];
  if (!mime) usage(`formato no soportado: ${file} (usa jpg, png o webp)`);
  const bytes = await readFile(file);
  return { uri: `data:${mime};base64,${bytes.toString("base64")}`, kb: Math.round(bytes.length / 1024) };
}

async function getUsdMxnRate() {
  const sources = [
    {
      url: "https://api.frankfurter.dev/v1/latest?base=USD&symbols=MXN",
      read: (json) => ({ rate: json?.rates?.MXN, date: json?.date }),
    },
    {
      url: "https://api.frankfurter.app/latest?from=USD&to=MXN",
      read: (json) => ({ rate: json?.rates?.MXN, date: json?.date }),
    },
  ];
  for (const source of sources) {
    try {
      const response = await fetch(source.url, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) continue;
      const { rate, date } = source.read(await response.json());
      if (Number.isFinite(Number(rate)) && Number(rate) > 0) {
        return { rate: Number(rate), source: `Frankfurter (BCE) del ${date}` };
      }
    } catch {
      // Prueba la siguiente fuente.
    }
  }
  return { rate: FALLBACK_USD_MXN, source: "USD_MXN_RATE (valor de respaldo)" };
}

function describeError(error) {
  if (error instanceof APIError) {
    const body = error.error && typeof error.error === "object" ? error.error : {};
    const name = body.error ?? body.name ?? error.name;
    const message = body.message ?? error.message;
    const outOfCredits = error.status === 429 && /credit/i.test(`${name} ${message}`);
    return { text: `${error.status} ${name}: ${message}`, outOfCredits };
  }
  return { text: String(error?.message ?? error), outOfCredits: false };
}

async function saveOutputs(outputs, outDir, key) {
  const files = [];
  for (const [index, output] of outputs.entries()) {
    let buffer;
    let ext = ".jpg";
    if (output.startsWith("data:")) {
      const match = /^data:image\/([\w+.-]+);base64,(.*)$/s.exec(output);
      if (match?.[1] === "png") ext = ".png";
      buffer = Buffer.from(match ? match[2] : output.slice(output.indexOf(",") + 1), "base64");
    } else {
      const response = await fetch(output);
      if (!response.ok) throw new Error(`no se pudo descargar ${output}: ${response.status}`);
      if ((response.headers.get("content-type") ?? "").includes("png")) ext = ".png";
      buffer = Buffer.from(await response.arrayBuffer());
    }
    const suffix = outputs.length > 1 ? `-${index + 1}` : "";
    const file = path.join(outDir, `${key}${suffix}${ext}`);
    await writeFile(file, buffer);
    files.push(file);
  }
  return files;
}

const mxn = (credits, fx) => credits * USD_PER_CREDIT * fx.rate;

async function main() {
  const { values } = parseArgs({
    options: {
      model: { type: "string" },
      garment: { type: "string" },
      out: { type: "string" },
      configs: { type: "string", default: DEFAULT_CONFIGS },
      category: { type: "string", default: "tops" },
      prompt: { type: "string" },
      "dry-run": { type: "boolean", default: false },
    },
  });

  if (!values.model || !values.garment || !values.out) usage("faltan --model, --garment o --out");
  const keys = values.configs
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean);
  const unknown = keys.filter((key) => !CONFIGS[key]);
  if (unknown.length) usage(`configuración desconocida: ${unknown.join(", ")}`);

  const [model, garment, fx] = await Promise.all([
    toDataUri(values.model),
    toDataUri(values.garment),
    getUsdMxnRate(),
  ]);
  await mkdir(values.out, { recursive: true });

  const expectedTotal = keys.reduce((sum, key) => sum + CONFIGS[key].expectedCredits, 0);
  console.log(`Persona: ${values.model} (${model.kb} KB)`);
  console.log(`Prenda:  ${values.garment} (${garment.kb} KB)`);
  console.log(`Tipo de cambio: 1 USD = $${fx.rate.toFixed(4)} MXN · ${fx.source}`);
  console.log(`Precio: US$${USD_PER_CREDIT} por crédito ≈ $${mxn(1, fx).toFixed(2)} MXN`);
  console.log(
    `Configuraciones: ${keys.join(", ")} · créditos esperados: ${expectedTotal} ` +
      `(≈ US$${(expectedTotal * USD_PER_CREDIT).toFixed(3)} ≈ $${mxn(expectedTotal, fx).toFixed(2)} MXN)`,
  );
  if (values.prompt) console.log(`Prompt (tryon-max): ${values.prompt}`);

  if (values["dry-run"]) {
    console.log("\n--dry-run: no se llamó a FASHN.");
    return;
  }

  if (!process.env.FASHN_API_KEY?.trim()) {
    usage("falta FASHN_API_KEY en .env.development (pega tu llave de la API de FASHN)");
  }

  const client = new Fashn({ maxRetries: 1 });
  const rows = [];

  for (const key of keys) {
    const config = CONFIGS[key];
    process.stdout.write(`\n▶ ${config.label} … `);
    const started = performance.now();
    let result;
    let failure;
    try {
      result = await client.predictions.subscribe({
        ...config.build({
          modelImage: model.uri,
          garmentImage: garment.uri,
          category: values.category,
          prompt: values.prompt,
        }),
        timeout: 300_000,
        onQueueUpdate: (status) => process.stdout.write(`${status.status} `),
      });
    } catch (error) {
      failure = describeError(error);
    }
    const seconds = (performance.now() - started) / 1000;

    const row = {
      key,
      label: config.label,
      id: result?.id ?? null,
      status: result?.status ?? "error",
      expectedCredits: config.expectedCredits,
      credits: null,
      seconds: Number(seconds.toFixed(1)),
      files: [],
      error: null,
    };
    if (result?.status === "completed") {
      row.credits = typeof result.creditsUsed === "number" ? result.creditsUsed : null;
      row.files = await saveOutputs(result.output ?? [], values.out, key);
      console.log(`✓ ${row.seconds} s`);
    } else {
      row.error = failure?.text ?? (result?.error ? `${result.error.name}: ${result.error.message}` : "sin detalles");
      console.log(`✗ ${row.error}`);
    }
    rows.push(row);

    if (failure?.outOfCredits) {
      console.log("\nLa API de FASHN no tiene créditos: se detiene la prueba.");
      break;
    }
  }

  const completed = rows.filter((row) => row.status === "completed");
  console.log("\nResultados");
  console.table(
    rows.map((row) => {
      const credits = row.credits ?? row.expectedCredits;
      const measured = row.credits !== null;
      return {
        Configuración: row.label,
        Estado: row.status,
        Créditos: row.status === "completed" ? (measured ? credits : `~${credits} (esperado)`) : 0,
        USD: row.status === "completed" ? (credits * USD_PER_CREDIT).toFixed(3) : "0",
        MXN: row.status === "completed" ? mxn(credits, fx).toFixed(2) : "0",
        Segundos: row.seconds,
      };
    }),
  );

  if (completed.length) {
    const total = completed.reduce((sum, row) => sum + (row.credits ?? row.expectedCredits), 0);
    const average = total / completed.length;
    console.log(
      `Promedio por try-on: ${average.toFixed(2)} créditos ≈ US$${(average * USD_PER_CREDIT).toFixed(3)} ` +
        `≈ $${mxn(average, fx).toFixed(2)} MXN`,
    );
    console.log(
      `Total de la prueba: ${total} créditos ≈ US$${(total * USD_PER_CREDIT).toFixed(3)} ≈ $${mxn(total, fx).toFixed(2)} MXN`,
    );
    for (const row of completed) console.log(`Imagen ${row.label}: ${row.files.join(", ")}`);
  }

  const report = path.join(values.out, "results.json");
  await writeFile(report, JSON.stringify({ fx, usdPerCredit: USD_PER_CREDIT, prompt: values.prompt ?? null, rows }, null, 2));
  console.log(`Detalle: ${report}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
