import type { Metadata } from "next";
import { AddGarments } from "@/components/closet/add-garments";

export const metadata: Metadata = { title: "Agregar prendas" };

export default function NewGarmentPage() {
  return <AddGarments />;
}
