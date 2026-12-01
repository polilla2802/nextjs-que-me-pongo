import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Resuelve los alias de tsconfig ("@/…") sin plugins.
    tsconfigPaths: true,
    alias: {
      "server-only": fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
    // Las pruebas de reglas y de IA hablan con servicios externos: dales más tiempo.
    testTimeout: 20_000,
  },
});
