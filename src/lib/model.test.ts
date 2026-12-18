import test from "node:test";
import assert from "node:assert/strict";
import { fly, reach } from "./physics.ts";
import { confidence, GLIDE_ALL_SECONDS, physicsFor, GLIDE_MARGIN, glidesAllTheWay, FLOOR_HEIGHT, lastStopAt, costCurve, descent, lineOffset, UNCERTAINTY, CHECKED, MAP, METRES_PER_PX, PHYSICS, solve, worldToPx } from "./model.ts";

const spot = (x: number, y: number, h = 16) => ({ x, y, h, name: "t" });

test("long drops cost the measured ground speed per extra metre", () => {
  const a = descent(1100, PHYSICS.referenceHeight)!.time, b = descent(1000, PHYSICS.referenceHeight)!.time;
  // Diving and gliding cross the map at about the same measured speed, so 100 m more costs about 100 / that speed.
  const v = PHYSICS.divePxPerSec * METRES_PER_PX;
  assert.ok(Math.abs((a - b) - 100 / v) < 1.2, `${(a - b).toFixed(2)} s per 100 m`);
});

test("the drop runs in the real order: dive, glider, cut, reopen, ground", () => {
  for (const px of [100, 200, 300, 450, 800, 1200]) {
    const d = descent(px * METRES_PER_PX, 16)!;
    assert.ok(0 < d.gliderAt && d.gliderAt < d.cutAt && d.cutAt < d.reopenAt && d.reopenAt < d.time, `${px} px`);
  }
});

test("spots past maximum reach are unreachable, and farther is never faster", () => {
  assert.equal(descent(5000, 16), null);
  let last = 0;
  for (let px = 0; px <= PHYSICS.maxReachPx; px += 25) {
    const t = descent(px * METRES_PER_PX, 16)!.time;
    assert.ok(t >= last - 1e-9, `${px}`);
    last = t;
  }
});

test("long drops are flown glide first, at no cost in landing time", () => {
  // The glider is no faster than a dive across the map, so the order doesn't change the landing time.
  assert.ok(PHYSICS.glidePxPerSec <= PHYSICS.divePxPerSec * GLIDE_MARGIN, "measured glider speed is not faster");
  for (let d = 100; d <= 1800; d += 50) {
    const r = descent(d, 20), f = fly(d, 20, PHYSICS.physics);
    if (!r || !f) continue;
    assert.ok(Math.abs(r.time - f.time) < 1e-9, `${d} m: same landing time as the physics`);
    if (r.earlyPull) assert.ok(r.diveAt > 0 && r.diveAt < r.gliderAt && r.gliderAt < r.cutAt && r.cutAt < r.time, `${d} m: pull, glide, dive, open, cut`);
    else assert.equal(r.diveAt, 0);
  }
  assert.equal(descent(300, 20)!.earlyPull, false, "short drops just dive");
});


test("higher ground lands sooner", () => {
  assert.ok(descent(300, 100)!.time < descent(300, 0)!.time);
});

test("the route works in any direction", () => {
  for (let deg = 0; deg < 360; deg += 15) {
    const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
    const a = { x: 1024 - 1000 * c, y: 1024 - 1000 * s }, b = { x: 1024 + 1000 * c, y: 1024 + 1000 * s };
    const r = solve(a, b, spot(1200, 1100))!;
    assert.ok(r && r.f >= 0 && r.f <= 1 && r.total > 0, `heading ${deg}`);
  }
});

test("the jump is optimal against every other point on the route", () => {
  const a = { x: 300, y: 200 }, b = { x: 1800, y: 1700 }, t = spot(1400, 500);
  const r = solve(a, b, t)!;
  const len = Math.hypot(1500, 1500);
  for (let i = 0; i <= 200; i++) {
    const f = i / 200, jx = a.x + 1500 * f, jy = a.y + 1500 * f;
    const ds = descent(Math.hypot(jx - t.x, jy - t.y) * METRES_PER_PX, t.h);
    if (ds) assert.ok(r.total <= (f * len) / PHYSICS.busPxPerSec + ds.time + 1e-6);
  }
});

test("markers fall in order along the flight path", () => {
  const r = solve({ x: 100, y: 500 }, { x: 1900, y: 500 }, spot(1000, 800))!;
  const toSpot = (p: { x: number; y: number }) => Math.hypot(p.x - 1000, p.y - 800);
  assert.ok(toSpot(r.jump) > toSpot(r.deploy) && toSpot(r.deploy) > toSpot(r.cut));
});

test("cost curve starts at zero, and spots under the line cost nothing", () => {
  assert.equal(costCurve(16)[0][1], 0);
  assert.ok(lineOffset({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 0 }) < 1e-9);
});

test("map fit places world coordinates on the image", () => {
  const p = worldToPx(1017, -113174);
  assert.ok(p.x > 0 && p.x < MAP.size && p.y > 0 && p.y < MAP.size);
});

test("confidence carries the physics measurement error, and widens on estimated ground", () => {
  for (const m of [50, 300, 700, 1200]) {
    const c = confidence(m / METRES_PER_PX, PHYSICS.referenceHeight);
    assert.ok(c.seconds > 0.05 && c.seconds < 1.2, `${m} m: ±${c.seconds.toFixed(2)} s`);
    assert.ok(confidence(m / METRES_PER_PX, PHYSICS.referenceHeight, true).seconds >= c.seconds, `${m} m: estimated ground`);
  }
  // Doubling every value's error doubles the confidence: it is linear in the measurement errors.
  const mid = (CHECKED.minPx + CHECKED.maxPx) / 2;
  const one = confidence(mid, PHYSICS.referenceHeight).parts.physics;
  const saved = { ...UNCERTAINTY };
  for (const k of Object.keys(UNCERTAINTY) as (keyof typeof UNCERTAINTY)[]) UNCERTAINTY[k] *= 2;
  const two = confidence(mid, PHYSICS.referenceHeight).parts.physics;
  Object.assign(UNCERTAINTY, saved);
  assert.ok(Math.abs(two / one - 2) < 0.15, `${one.toFixed(3)} -> ${two.toFixed(3)}`);
});

test("short drops dive straight away", () => {
  const r = solve({ x: 100, y: 500 }, { x: 1900, y: 500 }, spot(1000, 700))!;
  assert.equal(r.descent.diveAt, 0);
  assert.deepEqual(r.dive, r.jump);
});

test("the bus clock at the jump is the bus time left to the end of the line", () => {
  const a = { x: 0, y: 1000 }, b = { x: 2048, y: 1000 };
  const r = solve(a, b, spot(1000, 1200))!;
  assert.ok(Math.abs(lastStopAt(a, b, r) + r.busTime - 2048 / PHYSICS.busPxPerSec) < 1e-9);
  // Drop c4530: the clock read 25 s at clip time 16 s, and the jump came at 31.96 s, so about 9 s were left.
  assert.ok(Math.abs(25 - (31.96 - 16) - 9) < 0.1);
});

test("landing on a roof is like landing on higher ground", () => {
  const ground = descent(300, 20)!.time, roof = descent(300, 20 + 3 * FLOOR_HEIGHT)!.time;
  assert.ok(roof < ground && ground - roof < 1, `${ground} vs ${roof}`);
});

test("medium drops dive and let the glider open by itself", () => {
  for (const d of [150, 300, 500]) {
    const r = descent(d, PHYSICS.referenceHeight)!;
    assert.equal(r.pullAt, 0, `${d} m`);
    assert.ok(r.gliderAt < r.cutAt && r.cutAt < r.reopenAt && r.reopenAt < r.time);
  }
});

test("long drops pull right after the jump, glide, then dive, and the glider opens by itself near the ground", () => {
  const r = descent(1200, PHYSICS.referenceHeight)!;
  assert.ok(r.earlyPull && r.diveAt > 1, `dive at ${r.diveAt}`);
  assert.ok(r.diveAt < r.gliderAt && r.gliderAt < r.cutAt && r.cutAt < r.time);
  const plan = solve({ x: 100, y: 100 }, { x: 1900, y: 100 }, spot(1000, 100 + 1200 / METRES_PER_PX))!;
  assert.ok(plan.descent.earlyPull && Math.hypot(plan.dive.x - plan.jump.x, plan.dive.y - plan.jump.y) > 10, "the Dive point is along the way");
});

test("at the edge of reach, the plan is to glide all the way rather than a dive of a few seconds", () => {
  const edgeM = reach(25, PHYSICS.physics) - 5;
  const near = descent(500, 25)!, edge = descent(edgeM, 25)!;
  assert.equal(glidesAllTheWay(near), false);
  assert.ok(edge.earlyPull && edge.gliderAt - edge.diveAt < GLIDE_ALL_SECONDS, `${edgeM.toFixed(0)} m: dive ${(edge.gliderAt - edge.diveAt).toFixed(1)} s`);
  assert.equal(glidesAllTheWay(edge), true);
});


test("on a map drawn at another scale, the same drop in metres gives the same plan", () => {
  // A map with half the pixels per metre: the same ground spans half as many pixels.
  const half = { size: 1024, sx: MAP.sx / 2, ox: MAP.ox / 2, sy: MAP.sy / 2, oy: MAP.oy / 2, scaleError: MAP.scaleError };
  const p2 = physicsFor(half);
  assert.ok(Math.abs(p2.metresPerPx - 2 * METRES_PER_PX) < 1e-9);
  const a = { x: 1720, y: 170 }, b = { x: 180, y: 1830 }, t = spot(900, 1000, 25);
  const big = solve(a, b, t)!, small = solve({ x: a.x / 2, y: a.y / 2 }, { x: b.x / 2, y: b.y / 2 }, spot(t.x / 2, t.y / 2, 25), p2)!;
  assert.ok(Math.abs(big.total - small.total) < 0.15, `${big.total} vs ${small.total}`);
  assert.ok(Math.abs(big.descent.time - small.descent.time) < 0.15);
  assert.ok(Math.abs(confidence(400, 25).seconds - confidence(200, 25, false, p2).seconds) < 1e-9);
});

test("the glider opens above the ground beneath it, not above the landing", () => {
  // Dropping into a valley past a 40 m ridge: the glider opens 40 m higher above the landing, so it comes out sooner.
  const flat = fly(300, 20, PHYSICS.physics)!, ridge = fly(300, 20, PHYSICS.physics, 60)!;
  assert.ok(ridge.gliderAt < flat.gliderAt - 0.5, `${ridge.gliderAt} vs ${flat.gliderAt}`);
  assert.ok(ridge.time > flat.time, "a longer end of the drop from higher up");
  // The plan reads that ground where the glider opens, short of the spot along the flight line.
  const a = { x: 100, y: 1000 }, b = { x: 1900, y: 1000 }, s = spot(1000, 1200, 20);
  const plain = solve(a, b, s)!, hilly = solve(a, b, s, PHYSICS, (q) => (Math.hypot(q.x - s.x, q.y - s.y) > 20 ? 60 : 20))!;
  assert.ok(hilly.descent.gliderAt < plain.descent.gliderAt);
});
