import type { Metadata } from "next";
import { SheinView } from "@/components/shein/shein-view";

export const metadata: Metadata = { title: "Compras en SHEIN" };

export default function SheinPage() {
  return <SheinView />;
}
