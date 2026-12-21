import type { Metadata } from "next";
import { DeclutterView } from "@/components/depurar/declutter-view";

export const metadata: Metadata = { title: "Depurar clóset" };

export default function DepurarPage() {
  return <DeclutterView />;
}
