import { Geist, Geist_Mono, Montserrat, Playfair_Display } from "next/font/google";

export const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/** Wordmark y encabezados en mayúsculas gruesas. */
export const montserrat = Montserrat({
  variable: "--font-montserrat",
  subsets: ["latin"],
});

/** Placa de latón de La Cabina: serif itálica grabada. */
export const playfair = Playfair_Display({
  variable: "--font-playfair",
  subsets: ["latin"],
  style: ["normal", "italic"],
  weight: ["600", "800"],
});
