import type { Metadata } from "next";
import { Calculator } from "@/components/Calculator";
import { OASIS } from "@/lib/maps";

export const metadata: Metadata = { title: OASIS.name };

export default function Page() {
  return <Calculator map={OASIS} />;
}
