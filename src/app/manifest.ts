import type { MetadataRoute } from "next";

/** Para instalar la app en el celular o la compu (se abre sin la barra del navegador, directo en el clóset). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "¿Qué me pongo?",
    short_name: "Qué me pongo",
    description: "Tu clóset como tienda y una cabina con IA que te dice qué ponerte.",
    lang: "es-MX",
    dir: "ltr",
    start_url: "/closet",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#111111",
    categories: ["lifestyle", "shopping"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "La Cabina", short_name: "Cabina", description: "¿Qué me pongo hoy?", url: "/cabina" },
      { name: "Agregar una prenda", short_name: "Agregar", url: "/closet/nueva" },
      { name: "Mis outfits", short_name: "Outfits", url: "/outfits" },
    ],
  };
}
