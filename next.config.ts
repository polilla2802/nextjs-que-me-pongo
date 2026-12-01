import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Solo en desarrollo: abrir la app desde el celular en la misma red Wi-Fi (http://192.168.x.x:3000).
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*"],
  experimental: {
    // La sección privada se dibuja en el navegador (AuthGate espera la sesión de Firebase con browser()),
    // así que el servidor no puede validar en desarrollo si cada navegación es "instantánea" y lo reporta
    // como error en el overlay. Solo se validan los segmentos que exporten `instant` explícitamente.
    instantInsights: { validationLevel: "manual-warning" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
