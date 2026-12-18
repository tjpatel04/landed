"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { clamp, type Confidence, costCurve, type Plan, type Pt, CHECKED } from "@/lib/model";
import { type HeightGrid, MAX_HEIGHT, MIN_HEIGHT, profile } from "@/lib/terrain";
import type { CalcMap } from "@/lib/maps";
import { planSteps } from "@/lib/planText";
import type { DropClock } from "./dropClock";
import s from "./calc.module.css";

export type HSrc = "terrain" | "set" | "estimate";

/** A number that counts to its new value instead of jumping. */
export function Num({ value, digits = 1 }: { value: number; digits?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const from = shown.current, to = value, start = performance.now();
    if (from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) { shown.current = to; el.textContent = to.toFixed(digits); return; }
    let raf = 0;
    const step = (now: number) => {
      const f = Math.min(1, (now - start) / 420), e = 1 - (1 - f) ** 3;
      shown.current = from + (to - from) * e;
      el.textContent = shown.current.toFixed(digits);
      if (f < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, digits]);
  return <span ref={ref}>{value.toFixed(digits)}</span>;
}

const STEPS = ["Bus start", "Bus end", "Landing spot", "Jump"];
/** Progress through the three clicks, joined by a line that fills as you go. */
export function Stepper({ step, prompt, hint, children }: { step: number; prompt: string; hint?: string; children?: React.ReactNode }) {
  return (
    <div className={s.stepper} role="status">
      <ol className={s.rail} style={{ "--p": step / (STEPS.length - 1) } as React.CSSProperties}>
        {STEPS.map((label, i) => <li key={label} data-state={i < step ? "done" : i === step ? "now" : "todo"}><span>{i < step ? "✓" : i + 1}</span><em>{label}</em></li>)}
      </ol>
      <div className={s.promptCol}>
        <p key={prompt} className={s.promptText}><strong>{prompt}</strong>{hint && <span>{hint}</span>}</p>
        {children}
      </div>
    </div>
  );
}

/**
 * The selected player's instructions, as a rail of steps in their colour. Every step is fully shown so it reads at a glance.
 * While the drop replays on the map, a bright line runs down the rail, and the dot for what's happening now pulses.
 */
export function PlanSteps({ clock, plan, color, place, lastStop, landmark, ridge }: { clock: DropClock; plan: Plan; color: string; place: string; lastStop: number; landmark?: string; ridge?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const j = plan.busTime;
  const steps = planSteps(plan, place, lastStop, { landmark, ridge });
  const marks = steps.map((st) => j + st.at);

  useEffect(() => {
    const el = list.current, wrap = box.current;
    if (!el || !wrap) return;
    // Dot positions, measured so the line meets each dot exactly however the text wraps.
    let tops: number[] = [];
    const measure = () => { tops = Array.from(el.children, (li) => (li as HTMLElement).offsetTop + 10); clock.seek(clock.t); };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    let lastNow = -2;
    const off = clock.onFrame((t) => {
      if (!tops.length) return;
      let i = marks.length - 1;
      while (i > 0 && t < marks[i]) i--;
      const now = t < marks[0] ? -1 : t >= marks[marks.length - 1] ? marks.length - 1 : i;
      const next = Math.min(i + 1, marks.length - 1);
      const f = t < marks[0] ? 0 : next === i ? 1 : clamp((t - marks[i]) / (marks[next] - marks[i]), 0, 1);
      const y = t < marks[0] ? tops[0] : tops[i] + (tops[next] - tops[i]) * f;
      wrap.style.setProperty("--y", `${(y - tops[0]).toFixed(1)}px`);
      if (now !== lastNow) {
        lastNow = now;
        Array.from(el.children).forEach((li, k) => { (li as HTMLElement).dataset.now = String(k === now); });
      }
    });
    return () => { ro.disconnect(); off(); };
  }, [clock, marks.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={box} className={s.planBox} style={{ "--c": color } as React.CSSProperties}>
      <span className={s.planHead} aria-hidden="true" />
      <ol ref={list} className={s.plan}>
        {steps.map(({ title, text }, i) => <li key={title} style={{ "--i": i } as React.CSSProperties}><b>{title}</b><span>{text}</span></li>)}
      </ol>
    </div>
  );
}

/** Where you touch down: the ground, or a roof some floors up. Each floor is one Fortnite wall, 3.84 m. */
export function Surface({ floors, manual, max, onFloors }: { floors: number; manual: boolean; max: number; onFloors: (n: number) => void }) {
  const roof = floors > 0;
  return (
    <div className={s.surface}>
      <span className={s.surfaceLabel}>Landing on</span>
      <div className={s.mini} role="radiogroup" aria-label="Landing surface">
        <button type="button" role="radio" aria-checked={!roof} onClick={() => onFloors(0)}>Ground</button>
        <button type="button" role="radio" aria-checked={roof} onClick={() => onFloors(roof ? floors : 2)}>Roof</button>
      </div>
      {roof && (
        <div className={s.floors}>
          <button type="button" onClick={() => onFloors(floors - 1)} aria-label="One floor lower">−</button>
          <span aria-live="polite">{floors} floor{floors === 1 ? "" : "s"} <i>+{Math.round(floors * 3.84)} m</i></span>
          <button type="button" onClick={() => onFloors(floors + 1)} disabled={floors >= max} aria-label="One floor higher">+</button>
        </div>
      )}
      {manual && <span className={s.surfaceNote}>Using the height you typed under Flight data.</span>}
    </div>
  );
}

export function Welcome({ size, map, onExample }: { size: number; map: CalcMap; onExample: () => void }) {
  return (
    <section className={s.welcome}>
      <p className={s.kicker}>{map.name} · {map.mode}</p>
      <h1>Three clicks to your <em>jump</em></h1>
      <ol>
        <li><b>1</b><span>On the spawn island, open your map and find the bus line.</span></li>
        <li><b>2</b><span>Click where the line starts and ends on this map.</span></li>
        <li><b>3</b><span>{size === 1 ? "Click where you want to land." : "Click a landing spot for each player."}</span></li>
      </ol>
      <button className={s.primary} onClick={onExample}>Show me an example <span aria-hidden="true">›</span></button>
      <p className={s.sub}>Have a screenshot of your map with the bus line? Use the screenshot button under the map, or paste or drop it in, and the bus line is read for you.</p>
      {!map.terrain && <p className={s.sub}>Timings here assume ground {Math.round(map.groundGuess ?? 28)} m up. If your spot is higher or lower, set its height under Flight data.</p>}
      {map.credit && <p className={s.sub}>Map image: <a href={map.credit.href} rel="noreferrer">{map.credit.text}</a></p>}
    </section>
  );
}

export function FlightData({ plan, spot, src, conf, terrain, offset, onHeight, onTerrain }: {
  plan: Plan; spot: Pt & { h: number }; src: HSrc; conf: Confidence; terrain: HeightGrid | null; offset: number; onHeight: (h: number) => void; onTerrain: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const ground = useMemo(() => (terrain ? profile(terrain, plan.jump, spot, 60) : null), [terrain, plan.jump, spot]);
  return (
    <div className={s.data}>
      <dl className={s.facts}>
        <div><dt>Jump to landing</dt><dd>{Math.round(plan.d)} m</dd></div>
        <div><dt>From the bus line</dt><dd>{Math.round(offset)} m</dd></div>
        <div><dt>Landing height</dt><dd>
          <input aria-label="Landing height in metres" type="number" min={MIN_HEIGHT} max={MAX_HEIGHT} step={1} value={draft ?? String(Math.round(spot.h))}
            onChange={(e) => { setDraft(e.target.value); const v = parseFloat(e.target.value); if (Number.isFinite(v)) onHeight(clamp(v, MIN_HEIGHT, MAX_HEIGHT)); }}
            onBlur={() => setDraft(null)} /> m
        </dd></div>
      </dl>
      <p className={s.sub}>
        {src === "terrain" && "Height comes from the map, plus any floors you set for a roof."}
        {src === "estimate" && "This spot's height is an estimate. Set it if you know it."}
        {src === "set" && <>You set this height. <button className={s.link} onClick={onTerrain}>Use terrain height</button></>}
      </p>
      <div className={s.conf}>
        <div><span>Confidence</span><b>{conf.level} · ±{conf.seconds.toFixed(1)} s</b></div>
        <p className={s.sub}>The time shown is the fastest possible drop, to within about ±{conf.seconds.toFixed(1)} s. Pros typically land {CHECKED.proMedianGap.toFixed(1)} s after it. <a href="/accuracy#confidence">What this means</a></p>
      </div>
      {ground && <GroundChart ground={ground} land={spot.h} />}
      <CostChart h={spot.h} offset={offset} />
    </div>
  );
}

function GroundChart({ ground, land }: { ground: (number | null)[]; land: number }) {
  const W = 340, H = 92, t = 10, b = 16, l = 30, r = 6;
  const vals = ground.filter((v): v is number => v !== null);
  if (vals.length < 2) return null;
  const lo = Math.min(0, ...vals), hi = Math.max(lo + 20, ...vals) + 5;
  const X = (i: number) => l + (i / (ground.length - 1)) * (W - l - r), Y = (v: number) => t + (1 - (v - lo) / (hi - lo)) * (H - t - b);
  const pts = ground.map((v, i) => (v === null ? null : `${X(i).toFixed(1)},${Y(v).toFixed(1)}`)).filter(Boolean);
  return (
    <>
      <h3>Ground under your flight path</h3>
      <svg viewBox={`0 0 ${W} ${H}`} className={s.chart} role="img" aria-label={`Ground height from the jump to the landing, between ${Math.round(Math.min(...vals))} and ${Math.round(Math.max(...vals))} metres`}>
        {[lo, (lo + hi) / 2, hi].map((v) => <g key={v}><line x1={l} x2={W - r} y1={Y(v)} y2={Y(v)} className={s.grid} /><text x={l - 5} y={Y(v) + 3} textAnchor="end">{Math.round(v)}m</text></g>)}
        <polygon points={`${X(0)},${H - b} ${pts.join(" ")} ${X(ground.length - 1)},${H - b}`} className={s.groundArea} />
        <polyline points={pts.join(" ")} className={s.groundLine} />
        <circle cx={X(ground.length - 1)} cy={Y(land)} r="4" className={s.here} />
        <text x={l} y={H - 3}>Jump</text><text x={W - r} y={H - 3} textAnchor="end">Landing</text>
      </svg>
    </>
  );
}

function CostChart({ h, offset }: { h: number; offset: number }) {
  const W = 340, H = 120, l = 34, b = 18, t = 8, r = 8;
  const curve = useMemo(() => costCurve(h), [h]);
  const maxO = curve[curve.length - 1][0], yMax = Math.max(10, Math.ceil(Math.max(...curve.map((c) => c[1])) / 10) * 10);
  const X = (o: number) => l + (o / maxO) * (W - l - r), Y = (v: number) => t + (1 - v / yMax) * (H - t - b);
  const here = curve.reduce((a, c) => (Math.abs(c[0] - offset) < Math.abs(a[0] - offset) ? c : a), curve[0]);
  const yt: number[] = [];
  for (let v = 0; v <= yMax; v += yMax > 40 ? 20 : 10) yt.push(v);
  return (
    <>
      <h3>Time lost by distance from the bus line</h3>
      <svg viewBox={`0 0 ${W} ${H}`} className={s.chart} role="img" aria-label={`Seconds lost against distance from the bus line. This spot loses about ${Math.round(here[1])} seconds.`}>
        {yt.map((v) => <g key={v}><line x1={l} x2={W - r} y1={Y(v)} y2={Y(v)} className={s.grid} /><text x={l - 5} y={Y(v) + 3} textAnchor="end">{v}s</text></g>)}
        <polyline points={curve.map((c) => `${X(c[0])},${Y(c[1])}`).join(" ")} className={s.curve} />
        {offset <= maxO && <circle cx={X(here[0])} cy={Y(here[1])} r="4.5" className={s.here} />}
        {[0, 500, 1000, 1500, 2000, 2500].filter((o) => o <= maxO).map((o) => <text key={o} x={X(o)} y={H - 4} textAnchor="middle">{o} m</text>)}
      </svg>
    </>
  );
}
