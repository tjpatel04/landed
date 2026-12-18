import type { Metadata } from "next";
import { MapDeck } from "@/components/MapDeck";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import s from "@/components/pages.module.css";

export const metadata: Metadata = { title: "Maps" };

export default function Maps() {
  return (
    <>
      <SiteHeader />
      <main className={s.page}>
        <h1 className={s.h1}>Choose your <em className="neon">map</em></h1>
        <MapDeck showSteps={false} />
      </main>
      <SiteFooter />
    </>
  );
}
