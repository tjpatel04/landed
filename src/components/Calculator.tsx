"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, ViewTransition } from "react";
import type { CalcMap } from "@/lib/maps";
import { clamp, confidence, dist, FLOOR_HEIGHT, glidesAllTheWay, lastStopAt, lerp, lineOffset, type MapPhysics, PHYSICS, physicsFor, type Plan, type Pt, solve, type Spot, where, worldToPx } from "@/lib/model";
import { heightAt, type HeightGrid, loadTerrain, MAX_HEIGHT, MIN_HEIGHT, relief, TERRAIN } from "@/lib/terrain";
import { EPIC_DISCLAIMER, SITE } from "@/lib/site";
import { empty, MAX_PLAYERS, MODES, phaseOf, place, type Plan as TeamPlan, setSize, clickMap } from "@/lib/team";
import { FlightData, type HSrc, PlanSteps, Stepper, Surface, Welcome } from "./CalcParts";
import { SHOT_ERROR, ShotButton, type ShotState, useRouteShot } from "./RouteShot";
import { DropBar, windowOf } from "./DropBar";
import { type DropClock, useClock } from "./dropClock";
import { Wordmark } from "./SiteChrome";
import { renderCard, type CardPlayer } from "./dropCard";
import { planSteps } from "@/lib/planText";
import { around, type Obstacle, overlap, placeTags, type Rect, type TagItem, tagWidth } from "@/lib/tagLayout";
import s from "./calc.module.css";

/** A spot, plus whether the player typed its height in. Otherwise height comes from the terrain. */
type CSpot = Spot & { manual?: boolean; floors?: number };
const MAX_FLOORS = 10;
type Resolved = CSpot & { src: HSrc };

const REF = PHYSICS.referenceHeight;
/** The height a spot is assumed to be on a map, until terrain or the player says otherwise. */
const guessOf = (map: CalcMap) => map.groundGuess ?? REF;
/** A map's named locations as spots on its map image, A to Z. Without a known height they use the map's guess. */
const namedSpots = (map: CalcMap): CSpot[] => map.pois.map((p) => ({ ...worldToPx(p.x, p.y, map.geo), h: p.h ?? NaN, name: p.name })).sort((a, b) => a.name.localeCompare(b.name));
const COLORS = ["var(--p1)", "var(--p2)", "var(--p3)", "var(--p4)"];
const TEAM_KEY = "landed.teamSize";
const RELIEF_KEY = "landed.relief";

const example = (map: CalcMap, named: CSpot[], size: number): TeamPlan => ({
  a: map.example.a, b: map.example.b, active: 0,
  spots: Array.from({ length: size }, (_, i) => {
    const n = named.find((x) => x.name === map.example.spots[i]);
    return n ? { ...n, h: Number.isFinite(n.h) ? n.h : guessOf(map) } : null;
  }),
});

/** The height a spot uses: typed in, else terrain, else the named location, else an estimate. */
function resolve(t: CSpot, g: HeightGrid | null, named: CSpot[], guess: number): Resolved {
  if (t.manual) return { ...t, src: "set" };
  // A roof sits on the ground under it, plus one wall height per floor.
  const roof = (t.floors ?? 0) * FLOOR_HEIGHT;
  const th = g ? heightAt(g, t) : null;
  if (th !== null) return { ...t, h: Math.round((th + roof) * 10) / 10, src: "terrain" };
  const n = t.name ? named.find((m) => m.name === t.name) : undefined;
  if (n && Number.isFinite(n.h)) return { ...t, h: n.h + roof, src: "terrain" };
  return { ...t, h: guess + roof, src: "estimate" };
}

/** A label beside a marker, its top-left corner at x, y from the marker, in screen pixels. Placed by placeTags. */
function Tag({ at, text }: { at?: { x: number; y: number }; text: string }) {
  if (!at) return null;
  const w = tagWidth(text);
  return <g className={s.tag} transform={`translate(${at.x} ${at.y})`}><rect width={w} height="18" rx="5" /><text x={w / 2} y="12.5" textAnchor="middle">{text}</text></g>;
}

/** Where a place name's label sits on screen, around its dot at c. */
const nameBox = (c: Pt, name: string, lift = 0): Rect => { const w = name.length * 6; return { x: c.x - w / 2, y: c.y - 19 - lift, w, h: 14 }; };
/** A place name with a landing marker on it moves up clear of the marker. */
const LIFT = 9;

/** Share links carry the whole plan. Everything read from the URL is range-checked before use. */
function encode(st: TeamPlan, spots: (Resolved | null)[]) {
  if (!st.a || !st.b) return "";
  const r = [st.a.x, st.a.y, st.b.x, st.b.y].map(Math.round).join(",");
  // Each spot: x, y, height, typed-in flag, floors. The last two are left off when not used.
  const t = spots.map((p) => {
    if (!p) return "-";
    const base = [p.x, p.y, p.h].map(Math.round).join(",");
    return p.floors ? `${base},${p.manual ? 1 : 0},${p.floors}` : p.manual ? `${base},1` : base;
  }).join(";");
  return `r=${r}&t=${t}`;
}
function decode(hash: string, size: number, named: CSpot[]): TeamPlan | null {
  try {
    const q = new URLSearchParams(hash.replace(/^#/, ""));
    const r = (q.get("r") ?? "").split(",").map(Number);
    if (r.length !== 4 || !r.every(Number.isFinite)) return null;
    const c = (v: number) => clamp(v, 0, size);
    const spots = (q.get("t") ?? "").split(";").slice(0, MAX_PLAYERS).map((v): CSpot | null => {
      const n = v.split(",").map(Number);
      if (n.length < 3 || n.length > 5 || !n.every(Number.isFinite)) return null;
      const p = { x: c(n[0]), y: c(n[1]) };
      const at = named.find((m) => dist(m, p) < 2);
      // Older links carry heights from before the terrain map, so only a height marked as typed-in is kept.
      return { ...p, h: clamp(n[2], MIN_HEIGHT, MAX_HEIGHT), name: at?.name ?? "", manual: n[3] === 1, floors: Math.round(clamp(n[4] ?? 0, 0, MAX_FLOORS)) };
    });
    const open = spots.findIndex((p) => !p);
    return { a: { x: c(r[0]), y: c(r[1]) }, b: { x: c(r[2]), y: c(r[3]) }, spots, active: open >= 0 ? open : 0 };
  } catch {
    return null;
  }
}

/**
 * Extra guidance from the terrain and the map labels:
 * - landmark: a named place near the Dive dot, so a long drop can dive "over Peely's Point" instead of counting.
 * - ridge: how much higher than the landing the ground gets on the way. The glider opens at a set height above the
 *   ground under you, so a high ridge before the landing can open it early.
 */
function cues(plan: Plan, spot: Pt & { h: number }, g: HeightGrid | null, named: CSpot[]): { landmark?: string; ridge?: number } {
  const out: { landmark?: string; ridge?: number } = {};
  // A named place near where you pull: something you can see, unlike your height.
  const at = plan.descent.pullAt ? plan.deploy : plan.descent.earlyPull ? plan.dive : null;
  if (at && named.length) {
    const near = named.reduce((b, n) => (dist(n, at) < dist(b, at) ? n : b), named[0]);
    if (dist(near, at) < 110) out.landmark = near.name;
  }
  if (g) {
    let top = -Infinity;
    const from = plan.descent.earlyPull ? plan.dive : plan.jump;
    for (let i = 0; i <= 40; i++) {
      const h = heightAt(g, lerp(from, plan.deploy, i / 40));
      if (h !== null) top = Math.max(top, h);
    }
    if (top - spot.h > 40) out.ridge = Math.round(top - spot.h);
  }
  return out;
}

/** A media query that is false on the server and during hydration, then live. */
function useMedia(query: string) {
  return useSyncExternalStore(
    (f) => { const m = matchMedia(query); m.addEventListener("change", f); return () => m.removeEventListener("change", f); },
    () => matchMedia(query).matches,
    () => false,
  );
}

/** How a screenshot went: reading, read, or what to try instead. */
function ShotNote({ state }: { state: ShotState }) {
  if (state.kind === "busy") return <span className={s.sub}>Finding the bus line…</span>;
  if (state.kind === "done") return <span className={s.sub}>Bus line read from your screenshot. Check it matches, and drag either end if not.</span>;
  if (state.kind === "error") return <span className={s.warn}>{SHOT_ERROR[state.reason]}</span>;
  return null;
}

type LiveRow = { plan: Plan; spot: Pt; color: string } | null;

/**
 * What moves with the drop clock: the bus riding the route, and each player's dot riding their pink line from the
 * jump to the landing. Written straight to the SVG, so playback never re-renders React.
 */
function Live({ clock, a, b, rows, k, phys }: { clock: DropClock; a: Pt; b: Pt; rows: LiveRow[]; k: number; phys: MapPhysics }) {
  const bus = useRef<SVGGElement>(null);
  const divers = useRef<(SVGGElement | null)[]>([]);
  const scale = useRef(k);
  const busSeconds = dist(a, b) / phys.busPxPerSec;

  useEffect(() => clock.onFrame((t) => {
    const kk = scale.current, p = lerp(a, b, Math.min(1, t / busSeconds));
    if (bus.current) {
      bus.current.setAttribute("transform", `translate(${p.x} ${p.y}) scale(${kk})`);
      bus.current.style.opacity = t <= busSeconds ? "1" : "0";
    }
    rows.forEach((r, i) => {
      const g = divers.current[i];
      if (!r || !g) return;
      const w = where(a, b, r.spot, r.plan, t, phys);
      g.style.opacity = w.stage === "bus" ? "0" : "1";
      g.setAttribute("transform", `translate(${w.at.x} ${w.at.y}) scale(${kk})`);
      if (g.dataset.stage !== w.stage) g.dataset.stage = w.stage;
    });
  }), [clock, a, b, rows, busSeconds, phys]);

  // Markers keep a constant on-screen size, so a zoom redraws them even when paused.
  useEffect(() => { scale.current = k; clock.seek(clock.t); }, [k, clock]);

  return (
    <g pointerEvents="none">
      <g ref={bus} className={s.bus}><circle r="5" className={s.busDot} /></g>
      {rows.map((r, i) => r && (
        <g key={i} ref={(el) => { divers.current[i] = el; }} className={s.diver} style={{ color: r.color }}>
          <circle r="14" className={s.landRing} />
          <path d="M-11 -4 Q0 -13 11 -4" className={s.wing} />
          <circle r="5.5" className={s.diverDot} />
        </g>
      ))}
    </g>
  );
}

export function Calculator({ map }: { map: CalcMap }) {
  const SIZE = map.geo.size;
  const NAMED = useMemo(() => namedSpots(map), [map]);
  const GUESS = guessOf(map);
  const phys = useMemo(() => physicsFor(map.geo), [map]);
  const [st, setSt] = useState<TeamPlan>(() => empty());
  const phase = phaseOf(st);
  const size = st.spots.length;
  const who = (i: number) => (size === 1 ? "You" : `Player ${i + 1}`);
  const [view, setView] = useState({ x: 0, y: 0, w: SIZE });
  const [box, setBox] = useState({ w: 800, h: 800 });
  const px = Math.max(1, Math.min(box.w, box.h));
  const [ghost, setGhost] = useState<Pt | null>(null);
  const [showData, setShowData] = useState(false);
  const [copied, setCopied] = useState<"" | "ok" | "manual">("");
  const [card, setCard] = useState<"" | "busy" | "saved" | "shared" | "error">("");
  const [terrain, setTerrain] = useState<HeightGrid | null>(null);
  const [showRelief, setShowRelief] = useState(false);
  const [sharp, setSharp] = useState(false);
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const coarse = useMedia("(pointer: coarse)");
  const svg = useRef<SVGSVGElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const reliefCanvas = useRef<HTMLCanvasElement>(null);
  const ghostFrame = useRef(0);
  const drag = useRef<null | "a" | "b" | number>(null);
  const pan = useRef<null | { x: number; y: number; vx: number; vy: number; moved: boolean }>(null);
  const touches = useRef(new Map<number, Pt>());
  const pinch = useRef<null | { d: number }>(null);
  const clock = useClock();
  const shot = useRouteShot(map, useCallback((a: Pt, b: Pt) => {
    setSt((c) => ({ ...c, a, b }));
    setView({ x: 0, y: 0, w: SIZE });
  }, [SIZE]));

  // The sharp map and the terrain wait until the page has settled.
  useEffect(() => {
    let live = true;
    const load = () => {
      setSharp(true);
      if (map.terrain) loadTerrain(map.terrain).then((g) => { if (live && g) setTerrain(g); });
    };
    const timer = window.setTimeout(() => {
      if ("requestIdleCallback" in window) requestIdleCallback(load, { timeout: 800 }); else load();
    }, 500);
    try { if (localStorage.getItem(RELIEF_KEY) === "1") queueMicrotask(() => setShowRelief(true)); } catch { /* Storage can be blocked. */ }
    return () => { live = false; clearTimeout(timer); };
  }, [map.terrain]);

  // Paint the shaded relief once, the first time it's switched on.
  const painted = useRef(false);
  useEffect(() => {
    const el = reliefCanvas.current;
    if (!showRelief || !terrain || !el || painted.current) return;
    el.getContext("2d")?.putImageData(relief(terrain), 0, 0);
    painted.current = true;
  }, [showRelief, terrain]);

  const k = view.w / px;
  const spots = useMemo(() => st.spots.map((t) => (t ? resolve(t as CSpot, terrain, NAMED, GUESS) : null)), [st.spots, terrain, NAMED, GUESS]);
  // The glider opens above whatever ground is beneath it, so the plan reads the terrain where it opens.
  const groundAt = useMemo(() => (terrain ? (q: Pt) => heightAt(terrain, q) : undefined), [terrain]);
  const plans = useMemo<(Plan | null)[]>(() => (st.a && st.b ? spots.map((t) => (t ? solve(st.a!, st.b!, t, phys, groundAt) : null)) : []), [st.a, st.b, spots, phys, groundAt]);
  const plan = plans[st.active] ?? null;
  const liveRows = useMemo<LiveRow[]>(() => plans.map((p, i) => (p && spots[i] ? { plan: p, spot: spots[i]!, color: COLORS[i] } : null)), [plans, spots]);
  const active = spots[st.active];


  const conf = plan && active ? confidence(plan.d / phys.metresPerPx, active.h, active.src === "estimate", phys) : null;

  // New plan: play the selected player's drop, from just before their jump to just after they land.
  const anyPlan = plans.some(Boolean);
  useEffect(() => {
    if (!plan) { clock.pause(); return; }
    const [from, to] = windowOf(plan);
    clock.range(from, to);
    const timer = window.setTimeout(() => { clock.seek(Math.max(0, from)); if (!still) clock.play(); }, 220);
    return () => clearTimeout(timer);
  }, [plan, clock, still]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); setBox({ w: r.width, h: r.height }); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const onHash = () => { const next = decode(location.hash, SIZE, NAMED); if (next) setSt(next); };
    queueMicrotask(() => {
      const shared = decode(location.hash, SIZE, NAMED);
      if (shared) { setSt(shared); return; }
      // Come back to the team size you used last.
      try {
        const saved = Number(localStorage.getItem(TEAM_KEY));
        if (saved) setSt((c) => setSize(c, saved));
      } catch { /* Storage can be blocked. The default team size still works. */ }
    });
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [SIZE, NAMED]);

  const toMap = useCallback((e: { clientX: number; clientY: number }): Pt => {
    const m = svg.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return { x: clamp(p.x, 0, SIZE), y: clamp(p.y, 0, SIZE) };
  }, [SIZE]);

  const zoomBy = useCallback((f: number, at?: Pt) => {
    setView((v) => {
      const w = clamp(v.w * f, 256, SIZE), c = at ?? { x: v.x + v.w / 2, y: v.y + v.w / 2 }, r = w / v.w;
      return { w, x: clamp(c.x - (c.x - v.x) * r, 0, SIZE - w), y: clamp(c.y - (c.y - v.y) * r, 0, SIZE - w) };
    });
  }, [SIZE]);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      // Two fingers: pinch to zoom around the midpoint.
      if (pinch.current && touches.current.size === 2) {
        const [p, q] = [...touches.current.values()], d = Math.hypot(p.x - q.x, p.y - q.y);
        if (d > 0) zoomBy(pinch.current.d / d, toMap({ clientX: (p.x + q.x) / 2, clientY: (p.y + q.y) / 2 }));
        pinch.current.d = d;
        return;
      }
      if (drag.current !== null) {
        const p = toMap(e), d = drag.current;
        setSt((c) => {
          if (d === "a") return { ...c, a: p };
          if (d === "b") return { ...c, b: p };
          return { ...c, spots: c.spots.map((t, i) => (i === d && t ? { ...p, h: GUESS, name: "", floors: (t as CSpot).floors } : t)) };
        });
      } else if (pan.current) {
        const P = pan.current, f = view.w / px;
        if (Math.hypot(e.clientX - P.x, e.clientY - P.y) > 6) P.moved = true;
        if (P.moved && view.w < SIZE) setView((v) => ({ ...v, x: clamp(P.vx - (e.clientX - P.x) * f, 0, SIZE - v.w), y: clamp(P.vy - (e.clientY - P.y) * f, 0, SIZE - v.w) }));
      }
    };
    const up = (e: PointerEvent) => {
      touches.current.delete(e.pointerId);
      if (touches.current.size < 2) pinch.current = null;
      drag.current = null;
      setTimeout(() => { pan.current = null; });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); };
  }, [px, toMap, view.w, zoomBy, SIZE, GUESS]);

  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoomBy(e.deltaY > 0 ? 1.2 : 1 / 1.2, toMap(e)); };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [toMap, zoomBy]);

  const placeSpot = useCallback((spot: Spot) => setSt((c) => place(c, spot)), []);

  /**
   * The marker labels, placed clear of each other, the markers, the flight line, the place names and the map buttons.
   * Place names still under a label or marker fade, except the one you're landing on.
   */
  const jumpText = plan ? `Jump · bus clock ${Math.floor(lastStopAt(st.a!, st.b!, plan, phys))}s` : "";
  const tagLayout = useMemo(() => {
    const S = (p: Pt) => ({ x: (p.x - view.x) / k, y: (p.y - view.y) / k });
    const ox = (box.w - px) / 2, oy = (box.h - px) / 2;
    const obstacles: Obstacle[] = [{ x: box.w - ox - 56, y: -oy, w: 56, h: (coarse ? 2 : 4) * 44 + 10, weight: 3 }];
    const markers: Obstacle[] = [];
    plans.forEach((p, i) => {
      const t = spots[i];
      if (!p || !t) return;
      for (const q of [p.jump, p.deploy, p.cut, t]) markers.push(around(S(q), 9));
      if (p.descent.earlyPull) markers.push(around(S(p.dive), 8));
    });
    for (const q of [st.a, st.b]) if (q) markers.push(around(S(q), 9));
    obstacles.push(...markers);
    const line = (A: Pt, B: Pt, weight: number) => {
      const n = Math.max(1, Math.ceil(Math.hypot(B.x - A.x, B.y - A.y) / 10));
      for (let m = 0; m <= n; m++) obstacles.push(around(lerp(A, B, m / n), 3, weight));
    };
    const pl = plan, t = active;
    if (pl && t) { const pts = [pl.jump, pl.dive, pl.deploy, pl.cut, t].map(S); for (let j = 0; j < pts.length - 1; j++) line(pts[j], pts[j + 1], 0.6); }
    if (st.a && st.b) line(S(st.a), S(st.b), 0.3);
    const own = new Set(spots.map((x) => x?.name).filter(Boolean));
    const names = NAMED.map((n) => ({ name: n.name, box: nameBox(S(n), n.name, own.has(n.name) ? LIFT : 0) }));
    // The names of the spots you land on matter most, so labels keep further off them.
    for (const n of names) obstacles.push({ ...n.box, weight: own.has(n.name) ? 2 : 0.6 });

    const items: (TagItem & { key: string })[] = [];
    if (st.a) items.push({ key: "a", at: S(st.a), r: 8, text: "Start" });
    if (st.b) items.push({ key: "b", at: S(st.b), r: 8, text: "End" });
    if (pl) {
      items.push({ key: "jump", at: S(pl.jump), r: 11, text: jumpText });
      items.push({ key: "glider", at: S(pl.deploy), r: 6, text: pl.descent.pullAt ? "Pull" : "Glider" });
      if (pl.descent.earlyPull && !glidesAllTheWay(pl.descent)) items.push({ key: "dive", at: S(pl.dive), r: 7, text: "Dive" });
      items.push({ key: "cut", at: S(pl.cut), r: 6, text: "Cut" });
    }
    const placed = placeTags(items, obstacles, { x: 0, y: 0, w: px, h: px });
    const at: Record<string, { x: number; y: number }> = {};
    items.forEach((it, i) => { at[it.key] = placed[i]; });
    const covers = [...placed.map((p) => p.rect), ...markers, ...names.filter((n) => own.has(n.name)).map((n) => n.box)];
    const dim = new Set(names.filter((n) => !own.has(n.name) && covers.some((c) => overlap(c, n.box) > 0)).map((n) => n.name));
    return { at, dim, own };
  }, [view, k, box, px, coarse, plans, spots, plan, active, st.a, st.b, NAMED, jumpText]);

  const liveLabels = !!st.b;
  const { dim, own } = tagLayout;
  const labels = useMemo(() => NAMED.map((n) => (
    <g key={n.name} className={s.label} data-live={liveLabels} data-dim={dim.has(n.name)} transform={`translate(${n.x} ${n.y}) scale(${k})`}
      onClick={(e) => { if (liveLabels) { e.stopPropagation(); placeSpot({ ...n }); } }}>
      <circle r="14" fill="transparent" className={s.hit} /><circle r="2.5" /><text y={own.has(n.name) ? -8 - LIFT : -8} textAnchor="middle">{n.name}</text>
    </g>
  )), [k, liveLabels, placeSpot, NAMED, dim, own]);

  const onMapClick = (e: React.MouseEvent) => {
    if (pan.current?.moved) return;
    const p = toMap(e);
    setSt((c) => clickMap(c, p, { ...p, h: GUESS, name: "" }));
    setGhost(null);
  };

  const resetShot = shot.reset;
  const newRoute = useCallback(() => { setSt((c) => ({ ...c, a: null, b: null })); setCopied(""); resetShot(); }, [resetShot]);
  const mapName = map.name;
  const chooseSize = (n: number) => {
    setSt((c) => setSize(c, n));
    try { localStorage.setItem(TEAM_KEY, String(n)); } catch { /* Not saved, and that's fine. */ }
  };
  const toggleRelief = () => {
    setShowRelief((v) => {
      try { localStorage.setItem(RELIEF_KEY, v ? "0" : "1"); } catch { /* Not saved, and that's fine. */ }
      return !v;
    });
  };
  const pickNamed = (i: number, name: string) => {
    const n = NAMED.find((m) => m.name === name);
    if (n) setSt((c) => place(c, { ...n }, i));
  };
  const setFloors = (floors: number) => setSt((c) => ({ ...c, spots: c.spots.map((t, i) => (i === c.active && t ? { ...t, floors: clamp(Math.round(floors), 0, MAX_FLOORS), manual: false } as CSpot : t)) }));
  const setHeight = (h: number | null) => setSt((c) => ({ ...c, spots: c.spots.map((t, i) => (i === c.active && t ? (h === null ? { ...t, manual: false } as CSpot : { ...t, h, manual: true } as CSpot) : t)) }));

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement, tag = el.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "r" || e.key === "R") newRoute();
      if (e.key === " " && tag !== "BUTTON" && el.getAttribute("role") !== "button") { e.preventDefault(); clock.toggle(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [newRoute, clock]);

  const copyLink = async () => {
    const hash = encode(st, spots);
    history.replaceState(null, "", `#${hash}`);
    try { await navigator.clipboard.writeText(location.href); setCopied("ok"); } catch { setCopied("manual"); }
  };

  /** The phone card: shared to the photo library on phones, downloaded elsewhere. */
  const saveCard = async () => {
    if (!st.a || !st.b) return;
    setCard("busy");
    try {
      const css = getComputedStyle(document.documentElement);
      const players: CardPlayer[] = plans.flatMap((p, i) => {
        const t = spots[i];
        if (!p || !t) return [];
        const c = confidence(p.d / phys.metresPerPx, t.h, t.src === "estimate", phys);
        const steps = planSteps(p, t.name || "your spot", lastStopAt(st.a!, st.b!, p, phys), cues(p, t, terrain, NAMED));
        return [{ label: who(i), place: t.name || "Custom spot", color: css.getPropertyValue(`--p${i + 1}`).trim() || "#ff3d8b", plan: p, spot: t, steps, plusMinus: c.seconds }];
      });
      if (!players.length) { setCard(""); return; }
      const blob = await renderCard({ map, a: st.a, b: st.b, players, font: getComputedStyle(document.body).fontFamily, disclaimer: EPIC_DISCLAIMER, site: SITE.name });
      const file = new File([blob], `${SITE.name.toLowerCase()}-${map.slug}-drop.png`, { type: "image/png" });
      if (coarse && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: `${SITE.name}: ${map.name} drop` });
        setCard("shared");
      } else {
        const url = URL.createObjectURL(blob), link = document.createElement("a");
        link.href = url; link.download = file.name; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        setCard("saved");
      }
    } catch (e) {
      // Closing the share sheet isn't a failure.
      setCard((e as Error).name === "AbortError" ? "" : "error");
    }
  };

  const nudge = (e: React.KeyboardEvent, target: "a" | "b" | number) => {
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
    if (!d) return;
    e.preventDefault();
    const by = e.shiftKey ? 20 : 4;
    const move = (p: Pt): Pt => ({ x: clamp(p.x + d[0] * by, 0, SIZE), y: clamp(p.y + d[1] * by, 0, SIZE) });
    setSt((c) => {
      if (target === "a") return c.a ? { ...c, a: move(c.a) } : c;
      if (target === "b") return c.b ? { ...c, b: move(c.b) } : c;
      return { ...c, active: target, spots: c.spots.map((t, i) => (i !== target || !t ? t : { ...move(t), h: GUESS, name: "", floors: (t as CSpot).floors })) };
    });
  };

  const step = phase === "start" ? 0 : phase === "end" ? 1 : phase === "spot" ? 2 : 3;
  const tap = coarse ? "Tap" : "Click";
  const prompt = phase === "start" ? `${tap} where the bus starts` : phase === "end" ? `${tap} where the bus ends` : size === 1 ? `${tap} where you want to land` : `${tap} a spot for Player ${st.active + 1}`;
  const hint = phase === "start" ? `Open your in-game map on the spawn island, and click the very start of the bus line. Or ${coarse ? "use" : "paste"} a screenshot of it` : phase === "end" ? "Click the very end of the line. The bus clock counts down to it" : `or pick a location name · ${size > 1 ? `Player ${st.active + 1} of ${size}` : "Step 3 of 3"}`;
  const grab = (e: React.PointerEvent, target: "a" | "b" | number) => {
    e.stopPropagation();
    e.preventDefault();
    drag.current = target;
    if (typeof target === "number") setSt((c) => ({ ...c, active: target }));
  };

  const ghostPlan = phase === "spot" && ghost && st.a && st.b ? (() => {
    const g = resolve({ ...ghost, h: GUESS, name: "" }, terrain, NAMED, GUESS);
    const pl = solve(st.a, st.b, g, phys, groundAt);
    return pl ? { pl, g } : null;
  })() : null;

  const ready = phase === "ready" && !!plan;

  return (
    <div className={s.app}>
      <header className={s.bar}>
        <Wordmark />
        <nav className={s.crumb} aria-label="Breadcrumb"><Link href="/maps">Maps</Link><span aria-hidden="true">/</span><strong>{mapName}</strong></nav>
      </header>

      <div className={s.stage} data-ready={ready}>
        <div ref={wrap} className={s.mapWrap}
          onDragOver={(e) => { if ([...e.dataTransfer.items].some((i) => i.kind === "file")) e.preventDefault(); }}
          onDrop={(e) => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); shot.read(f); } }}>
          <div className={s.square} style={{ width: px, height: px }}>
            {/* The map is its own layer, so markers can change without repainting it. */}
            <div className={s.layer} style={{ transform: `translate(${-view.x / k}px, ${-view.y / k}px) scale(${SIZE / view.w})` }}>
              <ViewTransition name={`map-${map.slug}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={s.base} src={map.imageSmall} width={1200} height={1200} alt="" decoding="sync" fetchPriority="high" draggable={false} />
              </ViewTransition>
              {/* The sharp map waits until the page has settled, then fades in over the top. */}
              {sharp && (
                // eslint-disable-next-line @next/next/no-img-element
                <img className={s.sharp} src={map.image} width={SIZE} height={SIZE} alt="" decoding="async" draggable={false}
                  ref={(el) => { if (el?.complete) el.dataset.on = "1"; }} onLoad={(e) => { e.currentTarget.dataset.on = "1"; }} />
              )}
              {terrain && <canvas ref={reliefCanvas} className={s.relief} data-on={showRelief} width={TERRAIN.size} height={TERRAIN.size} aria-hidden="true" />}
            </div>
          </div>
          <svg
            ref={svg} className={s.map} viewBox={`${view.x} ${view.y} ${view.w} ${view.w}`} preserveAspectRatio="xMidYMid meet" role="application"
            aria-label={`${mapName} map. Click to place the bus route and your landing spot.`}
            style={{ touchAction: view.w < SIZE ? "none" : "pan-y" }}
            onPointerDown={(e) => {
              if (e.pointerType === "touch") {
                touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                if (touches.current.size === 2) {
                  const [p, q] = [...touches.current.values()];
                  pinch.current = { d: Math.hypot(p.x - q.x, p.y - q.y) };
                  if (pan.current) pan.current.moved = true;
                  drag.current = null;
                  return;
                }
              }
              pan.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false };
            }}
            onPointerMove={(e) => {
              if (e.pointerType !== "mouse" || phase === "ready" || ghostFrame.current) return;
              const at = { clientX: e.clientX, clientY: e.clientY };
              ghostFrame.current = requestAnimationFrame(() => { ghostFrame.current = 0; setGhost(toMap(at)); });
            }}
            onPointerLeave={() => setGhost(null)}
            onClick={onMapClick}
          >
            {labels}

            {st.a && (st.b || (phase === "end" && ghost)) && (() => {
              const end = st.b ?? ghost!;
              const len = dist(st.a, end), ang = (Math.atan2(end.y - st.a.y, end.x - st.a.x) * 180) / Math.PI;
              const count = Math.floor(len / (120 * k));
              return <g pointerEvents="none">
                <line x1={st.a.x} y1={st.a.y} x2={end.x} y2={end.y} className={s.routeCase} vectorEffect="non-scaling-stroke" />
                <line x1={st.a.x} y1={st.a.y} x2={end.x} y2={end.y} className={s.route} data-ghost={!st.b} vectorEffect="non-scaling-stroke" />
                {st.b && Array.from({ length: count }, (_, i) => {
                  const q = lerp(st.a!, end, (i + 1) / (count + 1));
                  return <path key={i} d="M-3.5 -4 L2.5 0 L-3.5 4" className={s.chev} transform={`translate(${q.x} ${q.y}) scale(${k}) rotate(${ang})`} />;
                })}
              </g>;
            })()}

            {ghostPlan && ghost && <line x1={ghostPlan.pl.jump.x} y1={ghostPlan.pl.jump.y} x2={ghost.x} y2={ghost.y} className={s.ghostPath} vectorEffect="non-scaling-stroke" pointerEvents="none" />}

            {spots.map((t, i) => {
              const pl = plans[i];
              if (!pl || !t) return null;
              const on = i === st.active, tag = tagLayout.at;
              return <g key={i} className={on ? s.flightOn : s.flight} pointerEvents="none">
                <line x1={pl.jump.x} y1={pl.jump.y} x2={t.x} y2={t.y} className={s.halo} vectorEffect="non-scaling-stroke" />
                {pl.descent.earlyPull && <line x1={pl.jump.x} y1={pl.jump.y} x2={pl.dive.x} y2={pl.dive.y} stroke={COLORS[i]} className={s.glide} vectorEffect="non-scaling-stroke" />}
                <line x1={pl.dive.x} y1={pl.dive.y} x2={pl.deploy.x} y2={pl.deploy.y} stroke={COLORS[i]} className={s.fall} vectorEffect="non-scaling-stroke" />
                <line x1={pl.deploy.x} y1={pl.deploy.y} x2={pl.cut.x} y2={pl.cut.y} stroke={COLORS[i]} className={s.glide} vectorEffect="non-scaling-stroke" />
                <line x1={pl.cut.x} y1={pl.cut.y} x2={t.x} y2={t.y} stroke={COLORS[i]} className={s.fall} vectorEffect="non-scaling-stroke" />
                <g transform={`translate(${pl.deploy.x} ${pl.deploy.y}) scale(${k})`}><circle r="5" fill="#fff" stroke={COLORS[i]} strokeWidth="2.5" />{on && <Tag at={tag.glider} text={pl.descent.pullAt ? "Pull" : "Glider"} />}</g>
                <g transform={`translate(${pl.cut.x} ${pl.cut.y}) scale(${k})`}><circle r="5" fill={COLORS[i]} stroke="#fff" strokeWidth="2" />{on && <Tag at={tag.cut} text="Cut" />}</g>
                {pl.descent.earlyPull && !glidesAllTheWay(pl.descent) && <g transform={`translate(${pl.dive.x} ${pl.dive.y}) scale(${k})`}><rect x="-5" y="-5" width="10" height="10" rx="2" fill="#fff" stroke={COLORS[i]} strokeWidth="2.5" transform="rotate(45)" />{on && <Tag at={tag.dive} text="Dive" />}</g>}
                <g transform={`translate(${pl.jump.x} ${pl.jump.y}) scale(${k})`} style={{ color: COLORS[i] }}>
                  {on && !still && <circle r="9" className={s.pulse} />}
                  <circle r="7.5" fill="#fff" stroke={COLORS[i]} strokeWidth="3.5" />{on && <Tag at={tag.jump} text={jumpText} />}
                </g>
              </g>;
            })}

            {st.a && st.b && anyPlan && <Live clock={clock} a={st.a} b={st.b} rows={liveRows} k={k} phys={phys} />}

            {st.a && <g className={s.handle} tabIndex={0} role="button" aria-label="Bus start. Use arrow keys to move." onKeyDown={(e) => nudge(e, "a")} onPointerDown={(e) => grab(e, "a")} onClick={(e) => e.stopPropagation()} transform={`translate(${st.a.x} ${st.a.y}) scale(${k})`}>
              <circle r="22" fill="transparent" /><circle r="6.5" className={s.endpoint} /><Tag at={tagLayout.at.a} text="Start" />
            </g>}
            {st.b && <g className={s.handle} tabIndex={0} role="button" aria-label="Bus end. Use arrow keys to move." onKeyDown={(e) => nudge(e, "b")} onPointerDown={(e) => grab(e, "b")} onClick={(e) => e.stopPropagation()} transform={`translate(${st.b.x} ${st.b.y}) scale(${k})`}>
              <circle r="22" fill="transparent" /><circle r="6.5" className={s.endpoint} /><Tag at={tagLayout.at.b} text="End" />
            </g>}
            {spots.map((t, i) => t && <g key={i} className={s.handle} tabIndex={0} role="button" aria-label={`Landing spot for ${who(i)}. Use arrow keys to move.`} onKeyDown={(e) => nudge(e, i)} onPointerDown={(e) => grab(e, i)} onClick={(e) => e.stopPropagation()} transform={`translate(${t.x} ${t.y}) scale(${k})`}>
              <circle r="24" fill="transparent" /><circle r={size === 1 ? 9 : 11.5} fill={COLORS[i]} stroke="#fff" strokeWidth="2.5" />{size > 1 && <text y="4.5" textAnchor="middle" className={s.spotGlyph}>{i + 1}</text>}
            </g>)}

            {ghost && phase === "spot" && <g transform={`translate(${ghost.x} ${ghost.y}) scale(${k})`} pointerEvents="none"><circle r="6" className={s.cursor} /></g>}
          </svg>

          <div className={s.controls}>
            {/* On touch screens, pinch zooms, so the buttons would only cover the map. */}
            {!coarse && <button onClick={() => zoomBy(1 / 1.5)} aria-label="Zoom in">+</button>}
            {!coarse && <button onClick={() => zoomBy(1.5)} aria-label="Zoom out">−</button>}
            <button onClick={() => setView({ x: 0, y: 0, w: SIZE })} aria-label="Show the whole map" className={s.fit}>Fit</button>
            <button onClick={toggleRelief} aria-pressed={showRelief} disabled={!terrain} className={s.reliefBtn} aria-label="Show terrain heights" title="Terrain heights">
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M1 16 7 6l3.5 5L13 8l6 8z" /></svg>
            </button>
          </div>
          {showRelief && terrain && <div className={s.scale} aria-hidden="true"><span>Sea</span><i /><span>180 m+</span></div>}
        </div>

        <div className={s.dock}>
          {ready && plan ? (
            <DropBar steps={planSteps(plan, active?.name || "your spot", lastStopAt(st.a!, st.b!, plan, phys), active ? cues(plan, active, terrain, NAMED) : {})} color={COLORS[st.active]} conf={conf!} who={who(st.active)} />
          ) : phase === "ready" ? (
            <div className={s.stepper} role="status"><p className={s.promptText}><strong>Spot out of range</strong><span>Drag it closer to the bus line, or draw a new route.</span></p></div>
          ) : (
            <Stepper step={step} prompt={prompt} hint={hint}>
              {(phase === "start" || phase === "end" || shot.state.kind !== "idle") && (
                <div className={s.shotRow}>
                  {shot.state.kind !== "done" && <ShotButton onFile={shot.read} busy={shot.state.kind === "busy"} />}
                  <ShotNote state={shot.state} />
                </div>
              )}
            </Stepper>
          )}
        </div>
      </div>

      <aside className={s.panel}>
        <section className={s.sec}>
          <div className={s.seg} role="radiogroup" aria-label="Team size" style={{ "--i": size - 1 } as React.CSSProperties}>
            <span className={s.segPill} aria-hidden="true" />
            {MODES.map((m) => <button key={m.size} type="button" role="radio" aria-checked={size === m.size} onClick={() => chooseSize(m.size)}>{m.label}</button>)}
          </div>
          <ul className={s.team}>
            {spots.map((t, i) => (
              <li key={i} className={s.member} data-on={i === st.active} style={{ "--c": COLORS[i] } as React.CSSProperties} onClick={() => setSt((c) => ({ ...c, active: i }))}>
                <span className={s.dot}>{size > 1 ? i + 1 : ""}</span>
                <select aria-label={`Landing spot for ${who(i)}`} data-empty={!t} value={t ? t.name || "__custom" : ""} onChange={(e) => pickNamed(i, e.target.value)}>
                  {!t && <option value="">Choose a spot</option>}
                  {t && !t.name && <option value="__custom">Custom spot</option>}
                  {NAMED.map((n) => <option key={n.name} value={n.name}>{n.name}</option>)}
                </select>
                <span className={s.time} title="Jump when the bus clock shows this">{plans[i] ? `Bus ${Math.floor(lastStopAt(st.a!, st.b!, plans[i]!, phys))}s` : ""}</span>
              </li>
            ))}
          </ul>
        </section>

        {!st.a && !st.spots.some(Boolean) ? (
          <Welcome size={size} map={map} onExample={() => setSt(example(map, NAMED, size))} />
        ) : (
          <>
            <section className={s.sec}>
              <h2><span className={s.dotSm} style={{ background: COLORS[st.active] }} />{size === 1 ? "Your plan" : `Player ${st.active + 1}'s plan`}</h2>
              {ready && plan && active ? (
                <>
                  {active.src === "estimate" && map.terrain && <p className={s.warn} role="status">This spot is off the island, so its height is a guess. Check it&apos;s where you meant to land.</p>}
                  <Surface floors={active.floors ?? 0} manual={!!active.manual} max={MAX_FLOORS} onFloors={setFloors} />
                  <PlanSteps clock={clock} key={`${st.active}:${Math.round(plan.jump.x)},${Math.round(plan.jump.y)}`} plan={plan} color={COLORS[st.active]} place={active.name || "your spot"} lastStop={lastStopAt(st.a!, st.b!, plan, phys)} {...cues(plan, active, terrain, NAMED)} />
                  <p className={s.sub}>{tap} the map to move {size === 1 ? "your spot" : `Player ${st.active + 1}`}, or drag any marker.</p>
                </>
              ) : phase === "ready" ? <p className={s.warn}>This spot is too far from the bus to reach. {tap} somewhere closer or draw a new route.</p> : <p className={s.sub}>Follow the steps under the map to get {size === 1 ? "your" : "this player's"} jump.</p>}
            </section>

            <section className={s.sec}>
              <div className={s.btns}>
                <button className={s.btn} onClick={newRoute}>New bus route{!coarse && <> <kbd>R</kbd></>}</button>
                <ShotButton onFile={shot.read} busy={shot.state.kind === "busy"} />
                <button className={s.btn} onClick={() => setSt((c) => ({ ...c, a: c.b, b: c.a }))} disabled={!st.a || !st.b}>Reverse bus</button>
                <button className={s.btnHot} onClick={copyLink} disabled={!st.a || !st.b}>{size === 1 ? "Copy link" : "Copy team link"}</button>
                <button className={s.btn} onClick={saveCard} disabled={!anyPlan || card === "busy"} aria-busy={card === "busy"}>{coarse ? "Save card to phone" : "Save phone card"}</button>
              </div>
              {shot.state.kind !== "idle" && phase === "ready" && <p className={s.shotRow}><ShotNote state={shot.state} /></p>}
              {card === "saved" && <p className={s.sub} role="status">Card saved as a picture. Put it on your phone or a second screen.</p>}
              {card === "shared" && <p className={s.sub} role="status">Card shared.</p>}
              {card === "error" && <p className={s.warn} role="status">Couldn&apos;t make the card. Try again, or copy the link instead.</p>}
              {copied === "ok" && <p className={s.sub} role="status">Link copied. Anyone who opens it sees this route and these spots.</p>}
              {copied === "manual" && <p className={s.sub} role="status">Couldn&apos;t reach your clipboard. Copy the link from the address bar.</p>}
            </section>

            {plan && active && ready && <section className={s.sec}>
              <button className={s.disclose} aria-expanded={showData} onClick={() => setShowData((v) => !v)}>Flight data <span aria-hidden="true">{showData ? "−" : "+"}</span></button>
              {showData && <FlightData plan={plan} spot={active} src={active.src} conf={conf!} terrain={terrain} offset={lineOffset(st.a!, st.b!, active, phys)} onHeight={(h) => setHeight(h)} onTerrain={() => setHeight(null)} />}
            </section>}
          </>
        )}
        <p className={s.legal}>{SITE.name} never reads your game. Timings are the fastest possible drop: how you fly can only add to them.{map.credit && <> Map image: <a href={map.credit.href} rel="noreferrer">{map.credit.text}</a>.</>} {EPIC_DISCLAIMER}</p>
      </aside>
    </div>
  );
}
