import type { Metadata } from "next";
import { ProbadorView } from "@/components/tryon/probador-view";

export const metadata: Metadata = { title: "Probador" };

export default function ProbadorPage() {
  return <ProbadorView />;
}
