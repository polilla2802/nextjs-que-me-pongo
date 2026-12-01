import type { Metadata } from "next";
import { CabinaView } from "@/components/cabina/cabina-view";

export const metadata: Metadata = { title: "La Cabina" };

export default function CabinaPage() {
  return <CabinaView />;
}
