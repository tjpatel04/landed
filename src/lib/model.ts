export type Pt = { x: number; y: number };
export type Spot = Pt & { h: number; name: string };

import DATA from "./model-data.json" with { type: "json" };
import { bottom, fly, reach, type Physics } from "./physics.ts";

/**
 * Physics values come from model-data.json. Each value is measured from replay files.
 * Nothing is fitted to how fast players were: their drops, in replays and broadcasts, are only the check.
 * Map pixels are the measured unit, and metres follow from METRES_PER_PX. Anything not measured is labelled here.
 */
/**
 * The drop physics, measured (physics.ts). Every landing time and glider timing comes from it,
 * using the ground height under each spot from the terrain map.
 */
export const PHYS: Physics = DATA.physics;
const BOTTOM = bottom(PHYS);

/** Where a map's pixels sit in the game world: world units to map pixels, x = sx * worldX + ox. 1 world unit = 1 cm. */
export type MapGeo = {
  size: number; sx: number; ox: number; sy: number; oy: number;
  scaleError?: number; // one standard error of the scale, as a fraction
};
/**
 * World units to pixels on the 2048 px Fortnite Infinite map. Fitted to where replay players stood: their positions
 * have to land on the heightmap, which is pixel-aligned to this image. Positions only,
 * no speeds or times. The scale is the landscape's own 128 cm per sample, and five replays agree within 0.2%.
 */
export const MAP: MapGeo = { size: 2048, sx: 0.0068129, ox: 964.5, sy: 0.0068129, oy: 1019.0, scaleError: 0.002 };
export const metresPerPx = (g: MapGeo) => 1 / (((g.sx + g.sy) / 2) * 100);
export const METRES_PER_PX = metresPerPx(MAP);

/**
 * A typical landing height in metres, used for spots without terrain and for the longest possible reach. A fixed
 * reference, not read from drops, so new pro data never moves the model (it was the mean ground under the first
 * broadcast landings, 28.1 m). Pro drops are only ever the check.
 */
export const REFERENCE_HEIGHT = 28;

export const PHYSICS = {
  busPxPerSec: DATA.busPxPerSec, // measured: mean over every measured bus ride
  divePxPerSec: DATA.divePxPerSec, // measured: ground speed in a full-speed dive
  glidePxPerSec: DATA.glidePxPerSec, // measured: ground speed with the glider open
  referenceHeight: REFERENCE_HEIGHT, // fixed: see REFERENCE_HEIGHT
  cutAfterSeconds: PHYS.minGlide, // the glider has to stay open this long before you can cut
  finalPhaseSeconds: BOTTOM.time, // from the glider opening by itself to touchdown
  reopenBeforeGround: BOTTOM.last,
  physics: PHYS,
  metresPerPx: METRES_PER_PX, // the map these pixel values are on
  scaleError: MAP.scaleError ?? 0, // how unsure the map's scale is, as a fraction
  get maxReachPx() { return reach(REFERENCE_HEIGHT, PHYS) / this.metresPerPx; },
};
export type MapPhysics = typeof PHYSICS;

/**
 * The same physics on another map. The game is the same, so speeds in metres per second carry over. Only the map's
 * pixel scale changes, so every pixel-based value is rescaled to it.
 */
export function physicsFor(g: MapGeo): MapPhysics {
  const k = METRES_PER_PX / metresPerPx(g); // Infinite pixels to this map's pixels
  if (Math.abs(k - 1) < 1e-9 && (g.scaleError ?? 0) === PHYSICS.scaleError) return PHYSICS;
  return {
    ...PHYSICS,
    busPxPerSec: PHYSICS.busPxPerSec * k, divePxPerSec: PHYSICS.divePxPerSec * k, glidePxPerSec: PHYSICS.glidePxPerSec * k,
    metresPerPx: metresPerPx(g), scaleError: g.scaleError ?? 0,
    get maxReachPx() { return reach(REFERENCE_HEIGHT, PHYS) / this.metresPerPx; },
  };
}

export const BUS_SPEED = PHYSICS.busPxPerSec * METRES_PER_PX; // m/s, assumes 1 world unit = 1 cm

/** Height of one Fortnite building floor: a wall is 384 units, 3.84 m. Roof height = ground + floors x this. */
export const FLOOR_HEIGHT = 3.84;

/**
 * BETA. Seconds of bus ride left at the moment you jump, from the jump to the end of the line you clicked.
 * The in-game "Last stop in" clock counts down once a second (measured on 4 drops from banner ticks). If the clicked
 * end is where it reaches 0 and it shows whole seconds rounded down, the clock at the jump is Math.floor of this.
 * Whether it rounds down or up is not confirmed yet, so the shown number can be 1 s off.
 */
export const lastStopAt = (a: Pt, b: Pt, plan: { busTime: number }, p = PHYSICS) => Math.max(0, dist(a, b) / p.busPxPerSec - plan.busTime);

export const worldToPx = (x: number, y: number, g: MapGeo = MAP): Pt => ({ x: g.sx * x + g.ox, y: g.sy * y + g.oy });
export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: Pt, b: Pt, f: number): Pt => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export type Descent = {
  time: number; // seconds from jump to touchdown
  gliderAt: number; // seconds after the jump that the glider opens
  cutAt: number; // seconds after the jump that the glider can be cut
  reopenAt: number; // seconds after the jump to reopen
  earlyPull: boolean; // the spot is too far to dive, so pull the glider straight away
  diveAt: number; // long drops: seconds after the jump to stop gliding and dive. 0 when you dive straight away
  holdExtra: number; // extra seconds on the glider before the cut, beyond the usual. 0 on most drops
  pullAt: number; // long drops: seconds after the jump to pull the glider by hand. 0 when it opens by itself
  pullHeight: number; // long drops: about how high above the ground that is, in metres. 0 when it opens by itself
};

/** Gliding first is only worth asking for when it spends clearly more height than this, in metres. */
export const PULL_MARGIN = 25;

/**
 * The fastest drop over d metres of ground to ground h metres high, from the physics. Null when out of reach.
 * Long drops pull the glider by hand. When that pull would be barely above where it opens by itself, the plan is
 * simply to stay on the glider once it opens.
 */
export function descent(d: number, h: number, p = PHYSICS, hOpen = h): Descent | null {
  const f = fly(d, h, p.physics, hOpen);
  if (!f) return null;
  // Or when staying on the glider doesn't fit: over a deep valley it opens too low to carry you up to the landing.
  const pulled = f.mode === "pull" && (f.glideUntil * p.physics.glideVv >= PULL_MARGIN || f.cutAt > f.reopenAt);
  if (pulled) {
    // Long drop, flown glide first: pull right after jumping, glide at the spot, dive at glideUntil, and the glider
    // opens by itself near the ground. Same landing time as diving first, and it doesn't depend on dive angle.
    const gliderAt = f.openAfterGlide, cutAt = gliderAt + p.cutAfterSeconds;
    return { time: f.time, gliderAt, cutAt, reopenAt: Math.max(cutAt, f.reopenAt), earlyPull: true, diveAt: f.glideUntil, holdExtra: 0, pullAt: 0, pullHeight: 0 };
  }
  return {
    time: f.time, gliderAt: f.gliderAt, cutAt: f.cutAt, reopenAt: f.reopenAt, earlyPull: false, diveAt: 0,
    holdExtra: Math.max(0, f.cutAt - f.gliderAt - p.cutAfterSeconds), pullAt: 0, pullHeight: 0,
  };
}

/** Glide-first drops where the dive would last under this long before the glider opens again: just glide all the way. */
export const GLIDE_ALL_SECONDS = 4;
export const glidesAllTheWay = (d: Descent) => d.earlyPull && d.gliderAt - d.diveAt < GLIDE_ALL_SECONDS;

/** When to pull by hand on a drop of d metres to ground h high: seconds after the jump, or 0 if it opens by itself. */
export const pullTime = (d: number, h: number, p = PHYSICS) => descent(d, h, p)?.pullAt ?? 0;

/**
 * How real drops compare with the physics, as totals only. The physics gives the fastest possible drop, so a real drop
 * should never beat it by more than measurement error.
 */
export const CHECKED = DATA.checked;

/** The glider has to beat the dive's ground speed by this factor before gliding out of the bus is ever advised. */
export const GLIDE_MARGIN = 1.03;
/** Typical height error for a spot off the terrain map, in metres. */
export const ESTIMATED_HEIGHT_ERROR = 20;
/** One standard error on each physics value, from how it was measured (model-data.json). */
export const UNCERTAINTY = DATA.uncertainty as Record<keyof Physics, number>;

export type Confidence = { seconds: number; level: "High" | "Medium" | "Low"; inRange: boolean; parts: { physics: number; model: number; terrain: number; scale: number; top: keyof Physics } };
/**
 * What the flight model leaves out (turning, the fraction of a second before the keys take effect, steering in free
 * fall). The quickest replay drops land within about this much of it.
 */
export const MODEL_ERROR = 0.1;

/**
 * How far the fastest possible landing time could be off, as one standard error in seconds. Each physics value's
 * own measurement error is carried through the flight: nudge the value by its error, see how much the landing moves,
 * and add the moves up. Off the terrain map, the unknown ground height adds its own part. Player drops play no part:
 * they only check that nobody beats the physics.
 */
export function confidence(mapPx: number, h: number, estimatedHeight = false, p: MapPhysics = PHYSICS): Confidence {
  const d = mapPx * p.metresPerPx, at = (P: Physics, g = h) => fly(d, g, P)?.time;
  const t0 = at(PHYS);
  let sum = 0, top: keyof Physics = "busAltitude", topMove = -1;
  if (t0 != null) {
    for (const k of Object.keys(UNCERTAINTY) as (keyof Physics)[]) {
      const e = UNCERTAINTY[k];
      if (!e) continue;
      const up = at({ ...PHYS, [k]: PHYS[k] + e / 2 }), dn = at({ ...PHYS, [k]: PHYS[k] - e / 2 });
      const move = up != null && dn != null ? Math.abs(up - dn) : 0; // central difference over one standard error
      sum += move * move;
      if (move > topMove) { topMove = move; top = k; }
    }
  }
  const physics = Math.sqrt(sum);
  let terrain = 0;
  if (estimatedHeight && t0 != null) {
    const up = at(PHYS, h + ESTIMATED_HEIGHT_ERROR / 2), dn = at(PHYS, h - ESTIMATED_HEIGHT_ERROR / 2);
    terrain = up != null && dn != null ? Math.abs(up - dn) : 0;
  }
  // Every distance on a map could be off by its scale's error.
  let scale = 0;
  if (p.scaleError && t0 != null) {
    const up = fly(d * (1 + p.scaleError), h, PHYS)?.time, dn = fly(d * (1 - p.scaleError), h, PHYS)?.time;
    scale = up != null && dn != null ? Math.abs(up - dn) / 2 : 0;
  }
  const seconds = Math.hypot(physics, MODEL_ERROR, terrain, scale);
  const px = d / METRES_PER_PX; // the measured range is in Infinite map pixels
  return { seconds, level: seconds <= 0.6 ? "High" : seconds <= 1.2 ? "Medium" : "Low", inRange: px >= CHECKED.minPx - 10 && px <= CHECKED.maxPx + 10, parts: { physics, model: MODEL_ERROR, terrain, scale, top } };
}

/** Where a player is, and what they're doing, a number of seconds after the bus leaves its start. */
export type Stage = "bus" | "dive" | "glide" | "fall" | "land" | "down";
export function where(a: Pt, b: Pt, spot: Pt, plan: Plan, t: number, p: MapPhysics = PHYSICS): { at: Pt; stage: Stage; since: number } {
  if (t < plan.busTime) return { at: lerp(a, b, (t * p.busPxPerSec) / (dist(a, b) || 1)), stage: "bus", since: t };
  const s = t - plan.busTime, ds = plan.descent;
  if (s >= ds.time) return { at: spot, stage: "down", since: s - ds.time };
  const stage: Stage = s < ds.diveAt ? "glide" : s < ds.gliderAt ? "dive" : s < ds.cutAt ? "glide" : s < ds.reopenAt ? "fall" : "land";
  return { at: pointAt(plan, spot, s), stage, since: s };
}

/** Where along the flight path a player is, a number of seconds after jumping. Long drops glide to the dive point first. */
export function pointAt(plan: Omit<Plan, "deploy" | "cut">, spot: Pt, s: number): Pt {
  const ds = plan.descent;
  if (ds.diveAt > 0 && s < ds.diveAt) return lerp(plan.jump, plan.dive, s / ds.diveAt);
  const from = ds.diveAt > 0 ? plan.dive : plan.jump;
  return lerp(from, spot, Math.min(1, (s - ds.diveAt) / (ds.time - ds.diveAt)));
}

export type Plan = { f: number; jump: Pt; dive: Pt; deploy: Pt; cut: Pt; d: number; descent: Descent; busTime: number; total: number };

/** The earliest possible landing at a spot, searching every jump point along the route. */
/** Ground height at a map point, or null where it isn't known. Lets the plan use the ground where the glider opens. */
export type GroundAt = (pt: Pt) => number | null;

/**
 * The ground under the point where the glider opens by itself: about the end sequence's ground distance short of
 * the spot, on the line from the jump. Without terrain, the spot's own height.
 */
export function openGround(jump: Pt, spot: Spot, p: MapPhysics, groundAt?: GroundAt): number {
  if (!groundAt) return spot.h;
  const back = Math.min(dist(jump, spot), END_DIST / p.metresPerPx);
  const at = lerp(spot, jump, back / Math.max(1e-9, dist(jump, spot)));
  return groundAt(at) ?? spot.h;
}
const END_DIST = bottom(PHYS, PHYS.diveVv).dist;

export function solve(a: Pt, b: Pt, spot: Spot, p: MapPhysics = PHYSICS, groundAt?: GroundAt): Plan | null {
  const len = dist(a, b);
  let best: Omit<Plan, "dive" | "deploy" | "cut"> | null = null;
  for (let i = 0; i <= 800; i++) {
    const f = i / 800;
    const jump = lerp(a, b, f);
    const d = dist(jump, spot) * p.metresPerPx;
    const ds = descent(d, spot.h, p, openGround(jump, spot, p, groundAt));
    if (!ds) continue;
    const busTime = (f * len) / p.busPxPerSec;
    const total = busTime + ds.time;
    if (!best || total < best.total) best = { f, jump, d, descent: ds, busTime, total };
  }
  if (!best) return null;
  // The dive point leaves exactly the maximum dive distance to go.
  const ds = best.descent;
  // Glide first on long drops: the Dive point is where you close the glider, at the measured glider ground speed.
  const dive = ds.earlyPull ? lerp(best.jump, spot, Math.min(1, (ds.diveAt * p.glidePxPerSec) / Math.max(1, dist(best.jump, spot)))) : best.jump;
  const base = { ...best, dive };
  return { ...base, deploy: pointAt(base, spot, ds.gliderAt), cut: pointAt(base, spot, ds.cutAt) };
}

/** Perpendicular distance in metres from a spot to the bus line. */
export function lineOffset(a: Pt, b: Pt, s: Pt, p: MapPhysics = PHYSICS): number {
  const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
  return (Math.abs((s.x - a.x) * dy - (s.y - a.y) * dx) / l) * p.metresPerPx;
}

/** Seconds lost, compared with a bus passing straight overhead, for each distance from the bus line. */
export function costCurve(h: number, p: MapPhysics = PHYSICS): [number, number][] {
  const best = (o: number) => {
    let m = Infinity;
    for (let x = 0; x <= 2600; x += 25) {
      const ds = descent(Math.hypot(o, x), h, p);
      if (ds) m = Math.min(m, ds.time - x / (p.busPxPerSec * p.metresPerPx));
    }
    return m;
  };
  const base = best(0);
  const max = Math.floor((p.maxReachPx * p.metresPerPx) / 50) * 50;
  const pts: [number, number][] = [];
  for (let o = 0; o <= max; o += 50) {
    const v = best(o) - base;
    if (Number.isFinite(v)) pts.push([o, v]);
  }
  return pts;
}
