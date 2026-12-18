import type { Metadata } from "next";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import s from "@/components/pages.module.css";
import { CHECKED } from "@/lib/model";
import { OASIS } from "@/lib/maps";

export const metadata: Metadata = { title: "Accuracy", description: "How close Landed's drop timings are, and how to get the most out of them." };

export default function Accuracy() {
  return (
    <>
      <SiteHeader />
      <main className={s.page}>
        <h1 className={s.h1}>Timings you can <em className="neon">trust</em></h1>
        <p className={s.intro}>Landed gives you the fastest possible drop to your spot, and when to jump for it. We check it against real drops, including pros in tournaments.</p>

        <div className={`${s.stats} ${s.three}`}>
          <div><b>{CHECKED.drops}</b><span>Real drops checked</span></div>
          <div><b>{CHECKED.faster}</b><span>Landed more than half a second sooner than our fastest time</span></div>
          <div><b>{CHECKED.proMedianGap.toFixed(1)} s</b><span>How far behind it the typical pro drop lands</span></div>
        </div>

        <h2 className={s.h2}>Get the most out of it</h2>
        <ul className={s.list}>
          <li><b>Click the bus line carefully.</b> A route that&apos;s a little off moves your jump with it. A screenshot of your map is the easiest way to get it right.</li>
          <li><b>Landing on a roof?</b> Choose Roof and set the floors.</li>
          <li><b>Fly it clean.</b> The time assumes a perfect drop. A late glider cut or a wobbly dive only makes you later.</li>
          <li><b>Trees and tall builds on the way</b> can open your glider early and cost you time.</li>
        </ul>

        <h2 className={s.h2} id="confidence">What confidence means</h2>
        <p className={s.note}>The ± beside your drop is how close our fastest possible time should be. It doesn&apos;t include how you fly.</p>
        <ul className={s.list}>
          <li><b>High:</b> within 0.6 s.</li>
          <li><b>Medium:</b> within 1.2 s. Usually a spot where we estimate the height.</li>
          <li><b>Low:</b> could be more than 1.2 s out. Treat it as a guide.</li>
        </ul>

        <h2 className={s.h2} id="reload-oasis">Reload Oasis</h2>
        <p className={s.note}>Oasis timings are rougher than Battle Royale&apos;s, as heights there are estimates. If you know your spot&apos;s height, set it under Flight data. Map image: <a href={OASIS.credit!.href} rel="noreferrer">{OASIS.credit!.text}</a>.</p>
      </main>
      <SiteFooter />
    </>
  );
}
