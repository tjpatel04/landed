/**
 * The drop as physics: the fastest way down, worked out from the game's own movement, measured in replay files.
 *
 * From the bus you start from a standstill, and both the sink and the ground speed build up at gravity (28 m/s²).
 * A dive trades sink for ground speed along one curve, from steepVv straight down to diveVv at full ground speed.
 * The glider opens by itself autoDeploy metres above the ground and brakes the sink at brakeBase + brakeDrag x sink,
 * while it steers up to full ground speed at glideSteer. You hold it at least minGlide seconds, cut, and free-fall:
 * ground speed carries on and the sink builds up to fallVv. The glider reopens by itself reopen metres up and brakes
 * the same way, keeping its ground speed to touchdown. If even the flattest dive can't reach the spot, you glide first.
 * Ground height comes from the terrain map, so the same physics works at any height, on any roof, anywhere.
 *
 * Distances and heights are metres, speeds m/s, times seconds.
 */
export type Physics = {
  busAltitude: number; // bus height above sea level (feet of a player in it)
  autoDeploy: number; // the glider opens by itself this high above the ground
  gravity: number; // how fast sink and ground speed build up, m/s², out of the bus and after a cut
  diveVh: number; // ground speed in the flattest dive
  diveVv: number; // sink rate in the flattest dive
  steepVv: number; // sink rate pointing straight down, where there's no ground speed
  shape: number; // bend of the dive curve: sink² falls with u = (ground speed / diveVh)² as (1 - shape) u + shape u²
  glideVh: number; // glider ground speed
  glideVv: number; // glider sink rate
  glideSteer: number; // how fast an open glider picks up ground speed, m/s²
  brakeBase: number; // an opening glider slows the sink v at brakeBase + brakeDrag x v, m/s²
  brakeDrag: number; // 1/s
  minGlide: number; // the glider has to stay open this long before you can cut
  fallVh: number; // free-fall ground speed after the cut
  fallVv: number; // free-fall top sink rate after the cut
  reopen: number; // the glider reopens by itself this high above the ground
};

/** Seconds to fall h metres when the sink starts at v0 and builds up at g to at most v1. */
export function fallTime(h: number, v0: number, v1: number, g: number) {
  if (h <= 0) return 0;
  const ramp = (v1 * v1 - v0 * v0) / (2 * g);
  return h >= ramp ? (v1 - v0) / g + (h - ramp) / v1 : (Math.sqrt(v0 * v0 + 2 * g * h) - v0) / g;
}

/** An opening glider slowing the sink from v to the glider's own: how long it takes, and how far it drops meanwhile. */
export function brake(P: Physics, v: number) {
  const a = P.brakeBase, b = P.brakeDrag, to = P.glideVv;
  if (v <= to) return { time: 0, drop: 0 };
  const log = Math.log((a + b * v) / (a + b * to));
  return { time: log / b, drop: (v - to) / b - (a / (b * b)) * log };
}

export type Flight = {
  time: number; // jump to touchdown
  mode: "steep" | "dive" | "pull"; // pointing down, a flatter dive, or a drop too long for any dive
  gliderAt: number; // seconds after the jump that the glider opens by itself, diving straight away
  cutAt: number; // on a long drop, diving straight away means staying on the glider longer before this
  reopenAt: number;
  // A long drop flown the robust way: pull right after jumping, glide straight at the spot, and dive after glideUntil
  // seconds. Both cross the map at the same measured speed, so the landing time is the same, but the glider's path is
  // fixed by the game while a dive depends on how steeply each player points down. 0 on drops with no pull.
  glideUntil: number;
  openAfterGlide: number; // with glide first: when the glider opens by itself after the dive
};

/**
 * The end of every drop, from the moment the glider opens at autoDeploy: brake, hold, cut, free fall, reopen, land.
 * vin is the sink rate when it opened and vh the ground speed. rise is how much higher the ground under the opening
 * point is than the landing: the glider opens autoDeploy above whatever is beneath it, so over a hill it opens higher
 * above the landing, and over a valley lower. extra is time on the glider beyond the shortest hold.
 */
export function bottom(P: Physics, vin = P.steepVv, rise = 0, vh = P.diveVh, extra = 0) {
  const hold = P.minGlide + extra, open = brake(P, vin);
  const cutHeight = P.autoDeploy + rise - open.drop - P.glideVv * Math.max(0, hold - open.time);
  const falls = cutHeight - P.reopen, fall = fallTime(falls, P.glideVv, P.fallVv, P.gravity);
  const v = falls > 0 ? Math.min(P.fallVv, Math.sqrt(P.glideVv ** 2 + 2 * P.gravity * falls)) : P.glideVv;
  const shut = brake(P, v);
  const last = shut.time + Math.max(0, Math.min(cutHeight, P.reopen) - shut.drop) / P.glideVv;
  const time = hold + fall + last, slower = Math.max(0, P.glideVh - vh);
  return { time, dist: P.glideVh * (hold + last) + P.fallVh * fall - (slower * slower) / (2 * P.glideSteer), hold, fall, last };
}

/** Ground speed of a dive that sinks at vv, between straight down and the flattest dive. */
export function diveVhAt(vv: number, P: Physics) {
  const top = P.steepVv ** 2, w = Math.min(1, Math.max(0, (top - vv * vv) / (top - P.diveVv ** 2))), s = P.shape;
  const u = (2 * w) / (1 - s + Math.sqrt((1 - s) ** 2 + 4 * s * w)); // solves (1 - s) u + s u² = w
  return P.diveVh * Math.sqrt(u);
}

/** Sink rate of a dive that crosses the ground at vh: the inverse of diveVhAt. */
export function diveVvAt(vh: number, P: Physics) {
  const u = Math.min(1, Math.max(0, vh / P.diveVh)) ** 2, top = P.steepVv ** 2;
  return Math.sqrt(top - (top - P.diveVv ** 2) * ((1 - P.shape) * u + P.shape * u * u));
}

/** Seconds to dive Hd metres at top sink vv, the sink building up from v0. */
const diveTime = (Hd: number, vv: number, P: Physics, v0 = 0) => fallTime(Hd, v0, vv, P.gravity);

/** The sink reached diving Hd metres towards a top of vv. */
const sinkAfter = (Hd: number, vv: number, P: Physics, v0 = 0) => Math.min(vv, Math.sqrt(v0 * v0 + 2 * P.gravity * Math.max(0, Hd)));

/** Ground lost building up to ground speed vh out of the bus. */
const startLoss = (vh: number, P: Physics) => (vh * vh) / (2 * P.gravity);

/** The glider can't open so low that the shortest hold and its braking take you into the ground. */
const MIN_OPEN_ABOVE_REOPEN = 30;

/** Glide tg seconds from the bus, then dive flat to where the glider opens by itself, and finish. */
function glideFirst(tg: number, H: number, top: number, rise: number, P: Physics) {
  const v0 = Math.min(P.glideVv, P.gravity * tg), Hd = H - P.glideVv * tg - top;
  const opens = tg + diveTime(Hd, P.diveVv, P, v0);
  const B = bottom(P, sinkAfter(Hd, P.diveVv, P, v0), rise), time = opens + B.time;
  return { opens, time, reopenAt: time - B.last, cover: P.glideVh * time - startLoss(P.glideVh, P) };
}

/**
 * The fastest way down over d metres of ground, to ground h metres high. Null if it's out of reach.
 * hOpen is the ground height where the glider opens by itself (about bottom().dist short of the spot). It opens
 * autoDeploy above that ground, which measures tighter in replays than above the landing.
 */
export function fly(d: number, h: number, P: Physics, hOpen = h): Flight | null {
  // How far above the landing the glider opens, however deep the ground under it.
  const rise = Math.max(P.reopen + MIN_OPEN_ABOVE_REOPEN - P.autoDeploy, hOpen - h);
  const top = P.autoDeploy + rise;
  const H = Math.max(top + 1, P.busAltitude - h); // height above this ground
  const Hd = H - top;
  const dive = (vv: number) => {
    const vh = diveVhAt(vv, P), opens = diveTime(Hd, vv, P), B = bottom(P, sinkAfter(Hd, vv, P), rise, vh);
    return { opens, B, cover: Math.max(0, vh * opens - startLoss(vh, P)) + B.dist };
  };
  if (dive(P.diveVv).cover >= d) {
    // Dive. Sink as fast as you can while still covering the ground: the steeper, the sooner you land.
    const steep = dive(P.steepVv).cover >= d;
    let vv = P.steepVv;
    if (!steep) {
      let lo = P.diveVv, hi = P.steepVv; // ground covered falls as vv rises
      for (let i = 0; i < 21; i++) { const mid = (lo + hi) / 2; if (dive(mid).cover >= d) lo = mid; else hi = mid; }
      vv = lo;
    }
    const { opens, B } = dive(vv), time = opens + B.time;
    return { time, mode: steep ? "steep" : "dive", gliderAt: opens, cutAt: opens + B.hold, reopenAt: time - B.last, glideUntil: 0, openAfterGlide: 0 };
  }
  // Too far for any dive. Glide just long enough that a flat dive covers the rest: all at full ground speed.
  let g0 = 0, g1 = (H - top) / P.glideVv;
  if (glideFirst(g1, H, top, rise, P).cover < d) return null; // even gliding all the way can't reach
  for (let i = 0; i < 24; i++) { const mid = (g0 + g1) / 2; if (glideFirst(mid, H, top, rise, P).cover >= d) g1 = mid; else g0 = mid; }
  const F = glideFirst(g1, H, top, rise, P);
  // Diving straight away lands at the same moment, by staying on the glider longer once it opens.
  const gliderAt = diveTime(Hd, P.diveVv, P), vin = sinkAfter(Hd, P.diveVv, P);
  let x0 = 0, x1 = Math.max(0, F.time - gliderAt);
  for (let i = 0; i < 14; i++) { const mid = (x0 + x1) / 2; if (gliderAt + bottom(P, vin, rise, P.diveVh, mid).time >= F.time) x1 = mid; else x0 = mid; }
  const B = bottom(P, vin, rise, P.diveVh, x1);
  return { time: F.time, mode: "pull", gliderAt, cutAt: gliderAt + B.hold, reopenAt: F.reopenAt, glideUntil: g1, openAfterGlide: F.opens };
}

/** Furthest reachable ground distance to ground h high: pull straight out of the bus and glide. */
export const reach = (h: number, P: Physics) => {
  const H = Math.max(P.autoDeploy + 1, P.busAltitude - h);
  return glideFirst((H - P.autoDeploy) / P.glideVv, H, P.autoDeploy, 0, P).cover;
};
