import { defineConfig } from "vitest/config";

export default defineConfig({
  // Resuelve los alias de tsconfig ("@/…") sin plugins.
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
    // Las pruebas de reglas hablan con los emuladores: dales más tiempo.
    testTimeout: 20_000,
  },
});
