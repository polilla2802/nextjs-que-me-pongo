import type { Metadata } from "next";
import { OutfitsView } from "@/components/outfit/outfits-view";

export const metadata: Metadata = { title: "Outfits" };

export default function OutfitsPage() {
  return <OutfitsView />;
}
