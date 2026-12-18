"use client";
import Link from "next/link";
import { useEffect, useRef, ViewTransition } from "react";
import { type CalcMap, MAPS } from "@/lib/maps";
import { PHYSICS, physicsFor, solve, worldToPx } from "@/lib/model";
import s from "./deck.module.css";

/** Each map's example: its bus route, its first example spot and the plan to it, drawn on the plate. */
const demo = (m: CalcMap) => {
  const poi = m.pois.find((p) => p.name === m.example.spots[0]);
  if (!poi) return null;
  const spot = { ...worldToPx(poi.x, poi.y, m.geo), h: poi.h ?? m.groundGuess ?? PHYSICS.referenceHeight, name: poi.name };
  const plan = solve(m.example.a, m.example.b, spot, physicsFor(m.geo));
  return plan ? { a: m.example.a, b: m.example.b, spot, plan } : null;
};

/** The map as a physical object. It settles as you scroll to it, follows your pointer, and flattens into the calculator when clicked. */
export function MapDeck({ showSteps = true }: { showSteps?: boolean }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    // One entrance, then the deck is still until you hover it. Nothing runs while scrolling.
    let done = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      el.setAttribute("data-in", "");
      done = window.setTimeout(() => el.setAttribute("data-done", ""), 2400);
      io.disconnect();
    }, { threshold: .25 });
    io.observe(el);
    // Fetch the sharp map in the background, so opening the calculator doesn't wait on it.
    const first = MAPS.find((m) => m.status === "live");
    const warm = () => { if (first && first.status === "live") new Image().src = first.image; };
    const timer = window.setTimeout(warm, 2500);
    return () => { io.disconnect(); clearTimeout(done); clearTimeout(timer); };
  }, []);

  const tilt = useRef(0);
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || tilt.current) return;
    const el = e.currentTarget, x = e.clientX, y = e.clientY;
    tilt.current = requestAnimationFrame(() => {
      tilt.current = 0;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--px", ((x - r.left) / r.width - .5).toFixed(3));
      el.style.setProperty("--py", ((y - r.top) / r.height - .5).toFixed(3));
    });
  };
  const onLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.style.setProperty("--px", "0");
    e.currentTarget.style.setProperty("--py", "0");
  };

  return (
    <div ref={root} className={s.deck}>
      <div className={s.scene} onPointerMove={onMove} onPointerLeave={onLeave}>
        {MAPS.map((m) => m.status === "live" ? (() => {
          const d = demo(m);
          return (
          <Link key={m.slug} href={`/maps/${m.slug}`} className={s.live} aria-label={`Open ${m.name}, ${m.mode}`}>
            <span className={s.plateWrap}>
              <ViewTransition name={`map-${m.slug}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={s.plate} src={m.imageSmall} width={1200} height={1200} alt="" decoding="async" />
              </ViewTransition>
              {d && <svg className={s.lines} viewBox={`0 0 ${m.geo.size} ${m.geo.size}`} aria-hidden="true">
                <line x1={d.a.x} y1={d.a.y} x2={d.b.x} y2={d.b.y} className={`${s.ln} ${s.bus} ${s.busCase}`} pathLength={1} />
                <line x1={d.a.x} y1={d.a.y} x2={d.b.x} y2={d.b.y} className={`${s.ln} ${s.bus}`} pathLength={1} />
                <line x1={d.plan.jump.x} y1={d.plan.jump.y} x2={d.spot.x} y2={d.spot.y} className={`${s.ln} ${s.path}`} pathLength={1} />
                <circle cx={d.spot.x} cy={d.spot.y} r="30" className={s.spot} />
                <circle cx={d.plan.jump.x} cy={d.plan.jump.y} r="24" className={s.jump} />
              </svg>}
            </span>
            <span className={s.caption}><b>{m.name}</b><span>{m.mode}</span></span>
          </Link>
          );
        })() : (
          <div key={m.slug} className={s.next}>
            <span className={s.ghostWrap}><span className={s.ghost} /></span>
            <span className={s.caption}><b>{m.name}</b><span>{m.mode}</span></span>
          </div>
        ))}
      </div>
      {showSteps && (
        <ol className={s.steps}>
          <li><span>1</span>Click where the bus starts.</li>
          <li><span>2</span>Click where it ends.</li>
          <li><span>3</span>Click your spot, and get your jump.</li>
        </ol>
      )}
    </div>
  );
}
