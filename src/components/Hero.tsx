"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import s from "./home.module.css";

export function Hero() {
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const v = video.current;
    if (!v || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let visible = true, ready = false, timer = 0;
    const sync = () => { if (ready && visible) v.play().catch(() => {}); else v.pause(); };
    // Let the page finish loading before the first frames start decoding. The poster is frame one, so the start is invisible.
    const begin = () => { timer = window.setTimeout(() => { ready = true; sync(); }, 120); };
    if (document.readyState === "complete") begin(); else addEventListener("load", begin, { once: true });
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); });
    io.observe(v);
    return () => { clearTimeout(timer); removeEventListener("load", begin); io.disconnect(); v.pause(); };
  }, []);

  return (
    <section className={s.hero}>
      <video ref={video} className={s.film} muted loop playsInline preload="auto" poster="/video/hero-poster.jpg" aria-hidden="true">
        <source src="/video/hero-small.mp4" type="video/mp4" media="(max-width: 700px)" />
        <source src="/video/hero.mp4" type="video/mp4" />
      </video>
      <div className={s.shade} />
      <div className={s.heroText}>
        <h1>Win the <em className="neonDark">drop</em>.</h1>
        <p>The free drop calculator for competitive Fortnite. Click the bus route, click your spot, and get your jump.</p>
        <Link href="/maps/fortnite-infinite" className={s.go}>Open Drop Calc <span aria-hidden="true">›</span></Link>
      </div>
      <span className={s.credit}>Footage: Epic Games</span>
    </section>
  );
}
