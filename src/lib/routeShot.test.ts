import test from "node:test";
import assert from "node:assert/strict";
import { findRoute, type Img } from "./routeShot.ts";

const MAP = 2048, REF = 512;

/** Smooth random terrain in greens and browns: plenty of texture to match, and nothing cyan. */
function fakeMap(): Img {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const waves = Array.from({ length: 24 }, () => ({ fx: (rnd() - 0.5) * 0.12, fy: (rnd() - 0.5) * 0.12, p: rnd() * 6.3, a: rnd() }));
  const data = new Uint8ClampedArray(REF * REF * 4);
  for (let y = 0; y < REF; y++) for (let x = 0; x < REF; x++) {
    let v = 0;
    for (const w of waves) v += w.a * Math.sin(w.fx * x + w.fy * y + w.p);
    const t = 0.5 + v / 8, i = (y * REF + x) * 4;
    data[i] = 70 + 120 * t; data[i + 1] = 90 + 110 * t; data[i + 2] = 30 + 40 * t; data[i + 3] = 255;
  }
  return { width: REF, height: REF, data };
}

/**
 * The map screen: the map at 0.93 of the screen height, a side panel, and cyan chevrons blended over the map from
 * `a` to `b` (map px), pointing the way the bus goes. `wave` is where the brightness wave is.
 */
function fakeShot(ref: Img, a: { x: number; y: number }, b: { x: number; y: number }, wave?: number, W = 1920, H = 1080): Img {
  const data = new Uint8ClampedArray(W * H * 4).fill(30);
  const s = (0.93 * H) / MAP, ox = W / 2 - (MAP * s) / 2, oy = H * 0.05;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const mx = (x - ox) / s, my = (y - oy) / s, i = (y * W + x) * 4;
    data[i + 3] = 255;
    if (mx < 0 || my < 0 || mx >= MAP || my >= MAP) continue;
    const j = (Math.floor((my * REF) / MAP) * REF + Math.floor((mx * REF) / MAP)) * 4;
    data[i] = ref.data[j]; data[i + 1] = ref.data[j + 1]; data[i + 2] = ref.data[j + 2];
  }
  // A side panel over part of the map, like the tournament box.
  for (let y = 160; y < 400; y++) for (let x = 40; x < 460; x++) { const i = (y * W + x) * 4; data[i] = 20; data[i + 1] = 60; data[i + 2] = 160; }
  // Chevrons every 18.7 screen px, as in game: two arms of a ">" pointing along the route, cyan, 70% opaque at their brightest.
  const A = { x: ox + a.x * s, y: oy + a.y * s }, B = { x: ox + b.x * s, y: oy + b.y * s };
  const L = Math.hypot(B.x - A.x, B.y - A.y), ux = (B.x - A.x) / L, uy = (B.y - A.y) / L;
  for (let n = 0, t = 9.35; t < L; n++, t += 18.7) {
    const alpha = wave === undefined ? 0.7 : [0.7, 0.55, 0.18, 0.12, 0.2][(n + wave) % 5];
    const cx = A.x + ux * t, cy = A.y + uy * t;
    for (let k = -5; k <= 5; k += 0.25) for (let w = -1; w <= 1; w += 0.5) {
      // Arm points: from the tip (cx, cy) back and out to each side.
      const back = Math.abs(k) * 0.9, px = cx - ux * back - uy * k + ux * w, py = cy - uy * back + ux * k + uy * w;
      const i = (Math.round(py) * W + Math.round(px)) * 4;
      const mix = (c: number, to: number) => data[c] * (1 - alpha) + to * alpha;
      data[i] = mix(i, 70); data[i + 1] = mix(i + 1, 235); data[i + 2] = mix(i + 2, 255);
    }
  }
  return { width: W, height: H, data };
}

const ref = fakeMap();
const near = (p: { x: number; y: number }, q: { x: number; y: number }, tol: number) => Math.hypot(p.x - q.x, p.y - q.y) < tol;

test("screenshot route: finds the map, the line, and which way the bus goes", () => {
  for (const [a, b] of [[{ x: 1700, y: 300 }, { x: 350, y: 1700 }], [{ x: 300, y: 900 }, { x: 1800, y: 1000 }]]) {
    const r = findRoute(fakeShot(ref, a, b), ref, MAP);
    assert.ok(r.ok, `no route: ${!r.ok && r.reason}`);
    assert.ok(r.fit.score > 0.9, `match ${r.fit.score}`);
    // Ends land within a chevron gap (18.7 screen px is about 38 map px here).
    assert.ok(near(r.a, a, 40), `start ${JSON.stringify(r.a)} vs ${JSON.stringify(a)}`);
    assert.ok(near(r.b, b, 40), `end ${JSON.stringify(r.b)} vs ${JSON.stringify(b)}`);
    // Reversed, it reads reversed.
    const back = findRoute(fakeShot(ref, b, a), ref, MAP);
    assert.ok(back.ok && near(back.a, b, 40) && near(back.b, a, 40), "reversed route");
  }
});

test("screenshot route: a screen that isn't the map, or a map with no route, says so", () => {
  const blank: Img = { width: 640, height: 360, data: new Uint8ClampedArray(640 * 360 * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 7919) % 251)) };
  const notMap = findRoute(blank, ref, MAP);
  assert.equal(notMap.ok, false);
  assert.equal(!notMap.ok && notMap.reason, "no-map");
  const shot = fakeShot(ref, { x: 1000, y: 1000 }, { x: 1000, y: 1001 });
  const noRoute = findRoute(shot, ref, MAP);
  assert.equal(!noRoute.ok && noRoute.reason, "no-route");
});

test("screenshot route: the end doesn't move with the brightness wave", () => {
  const a = { x: 1700, y: 300 }, b = { x: 350, y: 1700 };
  for (let wave = 0; wave < 5; wave++) {
    const r = findRoute(fakeShot(ref, a, b, wave), ref, MAP);
    assert.ok(r.ok, `wave ${wave}: no route`);
    assert.ok(near(r.b, b, 45), `wave ${wave}: end ${JSON.stringify(r.b)}`);
  }
});

test("screenshot route: blue blobs that aren't evenly spaced, like fog of war, aren't a route", () => {
  const shot = fakeShot(ref, { x: 1000, y: 1000 }, { x: 1000, y: 1001 });
  for (const x of [590, 600, 653, 671, 698, 760, 771, 842, 880, 893, 981, 1010, 1029, 1120, 1133, 1208])
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const i = ((560 + dy) * shot.width + x + dx) * 4;
      shot.data[i] = 60; shot.data[i + 1] = 225; shot.data[i + 2] = 250;
    }
  const r = findRoute(shot, ref, MAP);
  assert.equal(!r.ok && r.reason, "no-route");
});
