import type { Metadata, Viewport } from "next";
import { AuthProvider } from "@/lib/firebase/auth-context";
import { geistMono, geistSans, montserrat, playfair } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "¿Qué me pongo?",
    template: "%s · ¿Qué me pongo?",
  },
  description: "Tu clóset como tienda y una cabina con IA que te dice qué ponerte.",
  applicationName: "¿Qué me pongo?",
  // Instalada en el iPhone desde "Agregar a inicio": se abre sin la barra de Safari.
  appleWebApp: { capable: true, title: "Qué me pongo", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#111111",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es-MX"
      className={`${geistSans.variable} ${geistMono.variable} ${montserrat.variable} ${playfair.variable} h-full antialiased`}
    >
      {/* overflow-x-clip: red de seguridad para que nada ensanche la página en celular (no rompe el header sticky). */}
      <body className="min-h-full flex flex-col overflow-x-clip">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
