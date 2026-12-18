import Link from "next/link";
import { preload } from "react-dom";
import { Hero } from "@/components/Hero";
import { IntroStage } from "@/components/IntroStage";
import { LoopVideo } from "@/components/LoopVideo";
import { MapDeck } from "@/components/MapDeck";
import { Reveal } from "@/components/Reveal";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import s from "@/components/home.module.css";

const TRIO = "/maps/fortnite-infinite#r=1720,170,180,1830&t=1160,940,16;1116,1302,0;697,1174,0";
const CARDS = [
  { href: "/maps/fortnite-infinite", clip: "lobby", title: "Fast enough for the lobby", text: "Three clicks on the spawn island, and you have your jump." },
  { href: TRIO, clip: "trio", title: "A plan for your whole trio", text: "Give each teammate a spot, and share it all with one link." },
  { href: "/accuracy", clip: "numbers", title: "Numbers you can check", text: "Timings checked against real pro drops." },
];

export default function Home() {
  preload("/video/hero-poster.jpg", { as: "image", fetchPriority: "high" });
  return (
    <IntroStage>
      <SiteHeader />
      <main>
        <Hero />
        <Reveal delay={200}>
          <ul className={s.promises}>
            <li>Free to use</li><li>No sign-up</li><li>No usage caps</li><li>Built for trios</li><li>Never reads your game</li>
          </ul>
        </Reveal>
        <section className={s.band}>
          <Reveal><h2>Pick a map. Get your jump.</h2></Reveal>
          <MapDeck />
        </section>
        <section className={s.band}>
          <Reveal><h2>Made for the way you actually drop</h2></Reveal>
          <div className={s.cards}>
            {CARDS.map((c, i) => (
              <Reveal key={c.clip} delay={i * 110} className={s.cardWrap}>
                <Link href={c.href} className={s.card}>
                  <LoopVideo src={`/video/card-${c.clip}.mp4`} poster={`/images/card-${c.clip}.webp`} />
                  <h3>{c.title}</h3><p>{c.text}</p>
                </Link>
              </Reveal>
            ))}
          </div>
        </section>
        <Reveal>
          <section className={s.closing}>
            <h2>Plan your next <em className="neon">drop</em>.</h2>
            <Link href="/maps/fortnite-infinite">Open Drop Calc</Link>
          </section>
        </Reveal>
      </main>
      <SiteFooter />
    </IntroStage>
  );
}
