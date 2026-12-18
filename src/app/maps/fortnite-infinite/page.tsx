import type { Metadata } from "next";
import { Calculator } from "@/components/Calculator";
import { INFINITE } from "@/lib/maps";

export const metadata: Metadata = { title: INFINITE.name };

export default function Page() {
  return <Calculator map={INFINITE} />;
}
