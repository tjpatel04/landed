/**
 * Reads the bus route off a screenshot of the in-game map.
 *
 * 1. Find the map in the screenshot. The map screen opens zoomed out with the island at about 0.93 of the screen's
 *    height, so a coarse search over scale and position (normalised cross-correlation against our own map image)
 *    finds it, and two finer passes pin it to about a pixel. Stretched resolutions are searched too.
 * 2. Find the route. It is drawn as half-transparent cyan chevrons, so its colour depends on the ground under it.
 *    Comparing the screenshot with our map at the same place leaves what the game drew on top: chevrons are the
 *    pixels that turned much bluer, in blobs of a chevron's size.
 * 3. Fit a line through the chevrons. Each chevron is wider at its back than at its tip, which gives the direction
 *    of travel. They sit on an evenly spaced grid: blobs that don't (fog of war) aren't a route.
 * 4. Find the end. A wave of brightness runs along the line, so the last few chevrons can be too faint for step 2:
 *    follow the grid forward for as long as the chevron's shape is still there. The line ends half a gap past the
 *    last one, where the bus clock runs out.
 *
 * Measured on 1080p broadcast frames from three players: every map-screen frame
 * aligned, and frames of the same match taken at different points of the wave end in the same place.
 * Pure functions on pixel arrays, so it runs in a worker and in Node tests.
 */
import type { Pt } from "./model.ts";

/** RGBA pixels, as canvas ImageData gives them. */
export type Img = { width: number; height: number; data: Uint8ClampedArray | Uint8Array };
/** Screenshot position of a map point: x = ox + mapX * s * aspect, y = oy + mapY * s. */
export type Fit = { s: number; aspect: number; ox: number; oy: number; score: number };
export type RouteShot =
  | { ok: true; a: Pt; b: Pt; fit: Fit; chevrons: number }
  | { ok: false; reason: "no-map" | "no-route"; fit?: Fit };

/** Below this, the screenshot isn't the map screen (other game screens scored under 0.3, map screens over 0.85). */
export const MIN_MATCH = 0.6;
/** How evenly spaced a real route is, 0 to 1: routes scored 0.73 to 0.99, lines through fog of war under 0.45. */
const MIN_GRID = 0.65;
/** A faint chevron must have the shape of the others, and this much of their typical strength. */
const FAINT_SHAPE = 0.47, FAINT_STRENGTH = 0.15;
/** Stretched resolutions draw the map wider than tall: native, 1750, 1600 and 1440 x 1080 shown on 16:9. */
const ASPECTS = [1, 1920 / 1750, 1920 / 1600, 1920 / 1440];

type Gray = { w: number; h: number; v: Float32Array };

const gray = (img: Img): Gray => {
  const v = new Float32Array(img.width * img.height), d = img.data;
  for (let i = 0; i < v.length; i++) v[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  return { w: img.width, h: img.height, v };
};

/** Box-average resize: every output pixel is the mean of the input area it covers. Shrinking only. */
function shrink(g: Gray, w: number, h: number): Gray {
  const out = new Float32Array(w * h), fx = g.w / w, fy = g.h / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * fy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * fy));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * fx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * fx));
      let sum = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) sum += g.v[yy * g.w + xx];
      out[y * w + x] = sum / ((y1 - y0) * (x1 - x0));
    }
  }
  return { w, h, v: out };
}

/** Bilinear sample; NaN off the image. */
function sample(g: Gray, x: number, y: number) {
  if (x < 0 || y < 0 || x > g.w - 1 || y > g.h - 1) return NaN;
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(x0 + 1, g.w - 1), y1 = Math.min(y0 + 1, g.h - 1), fx = x - x0, fy = y - y0;
  const a = g.v[y0 * g.w + x0], b = g.v[y0 * g.w + x1], c = g.v[y1 * g.w + x0], d = g.v[y1 * g.w + x1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

const median = (xs: number[]) => { const s = [...xs].sort((p, q) => p - q); return s.length ? s[s.length >> 1] : NaN; };

/**
 * Coarse search: the middle of the screenshot, shrunk to 48 px tall, slid over our map at every scale from 0.55 to
 * 1.7 screen heights. Off-map area is padded with the ocean colour, so a map cut off by the screen edge still fits.
 */
function coarse(shot: Gray, ref: Gray, mapSize: number, aspects: number[]): Fit {
  const H = 48, f = H / shot.h, W = Math.max(1, Math.round(shot.w * f));
  const small = shrink(shot, W, H);
  const tx0 = Math.max(0, Math.round(W / 2 - H * 0.36)), tx1 = Math.min(W, Math.round(W / 2 + H * 0.36));
  const ty0 = Math.round(H * 0.15), ty1 = Math.round(H * 0.9), tw = tx1 - tx0, th = ty1 - ty0, n = tw * th;
  const T = new Float32Array(n);
  let tm = 0;
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) tm += T[y * tw + x] = small.v[(ty0 + y) * W + tx0 + x];
  tm /= n;
  let tss = 0;
  for (let i = 0; i < n; i++) { T[i] -= tm; tss += T[i] * T[i]; }

  let best: Fit = { s: 0, aspect: 1, ox: 0, oy: 0, score: -Infinity };
  const steps = 26;
  for (const aspect of aspects) {
    for (let k = 0; k < steps; k++) {
      const side = H * 0.55 * (1.7 / 0.55) ** (k / (steps - 1));
      const rw = Math.max(2, Math.round(side * aspect)), rh = Math.max(2, Math.round(side));
      const R = shrink(ref, rw, rh);
      // Pad by the template size, with the ocean colour from the map's top row.
      const sea = median(Array.from(R.v.subarray(0, rw)));
      const pw = rw + 2 * tw, ph = rh + 2 * th, P = new Float32Array(pw * ph).fill(sea);
      for (let y = 0; y < rh; y++) P.set(R.v.subarray(y * rw, (y + 1) * rw), (y + th) * pw + tw);
      // Integral images for each window's sum and sum of squares.
      const I = new Float64Array((pw + 1) * (ph + 1)), I2 = new Float64Array((pw + 1) * (ph + 1));
      for (let y = 0; y < ph; y++) {
        let r = 0, r2 = 0;
        for (let x = 0; x < pw; x++) {
          const v = P[y * pw + x]; r += v; r2 += v * v;
          I[(y + 1) * (pw + 1) + x + 1] = I[y * (pw + 1) + x + 1] + r;
          I2[(y + 1) * (pw + 1) + x + 1] = I2[y * (pw + 1) + x + 1] + r2;
        }
      }
      const box = (A: Float64Array, x: number, y: number) => A[(y + th) * (pw + 1) + x + tw] - A[y * (pw + 1) + x + tw] - A[(y + th) * (pw + 1) + x] + A[y * (pw + 1) + x];
      for (let y = 0; y <= ph - th; y++) {
        for (let x = 0; x <= pw - tw; x++) {
          const s1 = box(I, x, y), var_ = box(I2, x, y) - (s1 * s1) / n;
          if (var_ < 1e-6) continue;
          let num = 0;
          for (let j = 0; j < th; j++) {
            const row = (y + j) * pw + x, trow = j * tw;
            for (let i = 0; i < tw; i++) num += T[trow + i] * P[row + i];
          }
          const score = num / Math.sqrt(tss * var_);
          if (score > best.score) {
            // The template's corner (tx0, ty0) sits at padded (x, y), so the map's corner is at tx0 - (x - tw).
            best = { s: rh / f / mapSize, aspect: rw / rh, ox: (tx0 - (x - tw)) / f, oy: (ty0 - (y - th)) / f, score };
          }
        }
      }
    }
  }
  return best;
}

/**
 * Local search at one resolution: scale within ±span and position within ±shift screen-px-at-this-size, scored over
 * the middle 60% of the screen (side panels and buttons sit outside it).
 */
function refine(shot: Gray, ref: Gray, mapSize: number, fit: Fit, H: number, span: number, scales: number, shift: number): Fit {
  const f = Math.min(1, H / shot.h), W = Math.round(shot.w * f), h = Math.round(shot.h * f);
  const S = shrink(shot, W, h);
  const x0 = Math.round(W * 0.22), x1 = Math.round(W * 0.82), y0 = Math.round(h * 0.08), y1 = Math.round(h * 0.95);
  const k = ref.w / mapSize; // ref px per map px
  let best: Fit | null = null;
  for (let si = 0; si < scales; si++) {
    const ds = scales === 1 ? 1 : 1 - span + (2 * span * si) / (scales - 1);
    // Scale about the screen centre, so a scale change doesn't also move the map.
    const s = fit.s * ds, cx = shot.w / 2, cy = shot.h / 2;
    const ox0 = cx - (cx - fit.ox) * ds, oy0 = cy - (cy - fit.oy) * ds;
    // Our map, drawn where the fit puts it, with a margin for the shifts.
    const mw = x1 - x0 + 2 * shift, mh = y1 - y0 + 2 * shift, M = new Float32Array(mw * mh);
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
      const sx = (x0 - shift + x) / f, sy = (y0 - shift + y) / f;
      M[y * mw + x] = sample(ref, ((sx - ox0) / (s * fit.aspect)) * k, ((sy - oy0) / s) * k);
    }
    for (let dy = -shift; dy <= shift; dy++) for (let dx = -shift; dx <= shift; dx++) {
      let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
      for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) {
        // Shifting the map by (dx, dy) means screen (x, y) shows what was at (x - dx, y - dy).
        const a = M[(y - y0 + shift - dy) * mw + (x - x0 + shift - dx)];
        if (Number.isNaN(a)) continue;
        const b = S.v[y * W + x];
        n++; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
      }
      if (n < 100) continue;
      const cov = sab - (sa * sb) / n, va = saa - (sa * sa) / n, vb = sbb - (sb * sb) / n;
      const score = cov / Math.sqrt(va * vb);
      if (!best || score > best.score) best = { s, aspect: fit.aspect, ox: ox0 + dx / f, oy: oy0 + dy / f, score };
    }
  }
  return best ?? fit;
}

/** Where the map sits in the screenshot. `ref` is our map image (any size, square), `mapSize` its size in map px. */
export function locateMap(shot: Img, ref: Img, mapSize: number): Fit {
  const sg = gray(shot), rg = gray(ref);
  // Stretched resolutions are only tried when the screenshot doesn't fit at its own aspect.
  let fit = coarse(sg, rg, mapSize, ASPECTS.slice(0, 1));
  if (fit.score < 0.75) {
    const wide = coarse(sg, rg, mapSize, ASPECTS.slice(1));
    if (wide.score > fit.score) fit = wide;
  }
  fit = refine(sg, rg, mapSize, fit, 135, 0.05, 11, 3);
  fit = refine(sg, rg, mapSize, fit, 270, 0.015, 5, 2);
  return fit;
}

type Blob = { cx: number; cy: number; px: number[] };

/** Bilinear sample of one colour channel, clamped to the image. */
function channel(img: Img, px: number, py: number, c: number) {
  const { width: w, height: h, data: d } = img;
  const x = Math.min(w - 1.001, Math.max(0, px)), y = Math.min(h - 1.001, Math.max(0, py));
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, i = (y0 * w + x0) * 4 + c, j = i + w * 4;
  return d[i] * (1 - fx) * (1 - fy) + d[i + 4] * fx * (1 - fy) + d[j] * (1 - fx) * fy + d[j + 4] * fx * fy;
}

/** The evenly spaced grid that best fits positions along the line. Chevrons are about 18.9 px apart at 1080p. */
function grid(ts: number[], px: number) {
  let best = { step: 0, phase: 0, score: 0 };
  for (let p = 16; p <= 21.5; p += 0.02) {
    const step = p * px, w = (2 * Math.PI) / step;
    let re = 0, im = 0;
    for (const t of ts) { re += Math.cos(w * t); im += Math.sin(w * t); }
    const score = Math.hypot(re, im) / ts.length;
    if (score > best.score) best = { step, phase: Math.atan2(im, re) / w, score };
  }
  return best;
}

/**
 * The last chevron's position along the line, faint ones included. The template is the median of the chevrons already
 * found, in "more cyan than our map", so it follows the screenshot's own size, sharpness and compression.
 * `at` turns (along, across) into screen px, `dir` is the way the bus goes along the line.
 */
function lastChevron(shot: Img, ref: Img, mapSize: number, fit: Fit, ts: number[], g: { step: number; phase: number },
  at: (t: number, across: number) => Pt, dir: number, unit: number) {
  const k = ref.width / mapSize;
  const cyan = (img: Img, x: number, y: number) => channel(img, x, y, 1) + channel(img, x, y, 2) - 2 * channel(img, x, y, 0);
  const patch = (t: number) => {
    const v: number[] = [];
    for (let j = -9; j <= 9; j++) for (let i = -8; i <= 8; i++) {
      const p = at(t + dir * i * unit, j * unit);
      v.push(cyan(shot, p.x, p.y) - cyan(ref, ((p.x - fit.ox) / (fit.s * fit.aspect)) * k, ((p.y - fit.oy) / fit.s) * k));
    }
    const m = v.reduce((sum, x) => sum + x, 0) / v.length;
    return v.map((x) => x - m);
  };
  const dot = (p: number[], q: number[]) => p.reduce((sum, x, i) => sum + x * q[i], 0);
  const found = ts.map(patch), mid = found[0].map((_, i) => median(found.map((p) => p[i])));
  const m = mid.reduce((sum, x) => sum + x, 0) / mid.length, shape = mid.map((x) => x - m), norm = Math.sqrt(dot(shape, shape));
  const minStrength = FAINT_STRENGTH * median(found.map((p) => dot(p, shape)));
  const seen = dir > 0 ? Math.max(...ts) : Math.min(...ts);
  const from = g.phase + Math.round((seen - g.phase) / g.step) * g.step;
  // A label can hide a chevron or two, never more: three empty places in a row is past the end.
  let last = seen;
  for (let i = 1, empty = 0; empty < 3 && i <= 30; i++) {
    const t = from + dir * i * g.step;
    const hit = [-1, 0, 1].some((o) => {
      const p = patch(t + o * unit), strength = dot(p, shape);
      return strength >= minStrength && strength >= FAINT_SHAPE * norm * Math.sqrt(dot(p, p)) && strength > 0;
    });
    if (hit) { last = t; empty = 0; } else empty++;
  }
  return last;
}

/** Chevron pixels: much bluer than our map at the same place, and cyan in their own right. Grouped into blobs. */
function chevrons(shot: Img, ref: Img, mapSize: number, fit: Fit): { blobs: Blob[]; unit: number } {
  const { width: W, height: H, data: d } = shot;
  const unit = H / 1080; // chevrons are drawn at a fixed size on screen
  const k = ref.width / mapSize;
  // A 3x3 blur on the screenshot, against the bilinear-smoothed map, keeps compression noise out.
  const blur = (x: number, y: number, c: number) => {
    let sum = 0, n = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const xx = x + i, yy = y + j;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      sum += d[(yy * W + xx) * 4 + c]; n++;
    }
    return sum / n;
  };
  const refAt = (mx: number, my: number, c: number) => channel(ref, mx * k, my * k, c);
  const mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    // Cheap test on the raw pixel first: most of the screen is nowhere near cyan.
    if (d[i + 2] < 160 || d[i + 2] < d[i] + 50) continue;
    const mx = (x - fit.ox) / (fit.s * fit.aspect), my = (y - fit.oy) / fit.s;
    if (mx < 0 || my < 0 || mx >= mapSize || my >= mapSize) continue;
    const R = blur(x, y, 0), G = blur(x, y, 1), B = blur(x, y, 2);
    if (B > 170 && B > R + 60 && G > R + 30 && B - refAt(mx, my, 2) > 35 && G - refAt(mx, my, 1) > 10) mask[y * W + x] = 1;
  }
  // 8-connected blobs, kept when they're a chevron's size: buttons and labels are bigger, noise is smaller.
  const blobs: Blob[] = [], seen = new Uint8Array(W * H), stack: number[] = [];
  const minA = 15 * unit * unit, maxA = 260 * unit * unit, maxSpan = 32 * unit;
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    const px: number[] = [];
    stack.push(start); seen[start] = 1;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    while (stack.length) {
      const p = stack.pop()!, x = p % W, y = (p - x) / W;
      px.push(p);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      if (px.length > maxA * 4) continue; // far too big to be a chevron: stop growing, it gets dropped
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const xx = x + i, yy = y + j, q = yy * W + xx;
        if (xx >= 0 && yy >= 0 && xx < W && yy < H && mask[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    if (px.length < minA || px.length > maxA || x1 - x0 > maxSpan || y1 - y0 > maxSpan) continue;
    let cx = 0, cy = 0;
    for (const p of px) { cx += p % W; cy += Math.floor(p / W); }
    blobs.push({ cx: cx / px.length, cy: cy / px.length, px });
  }
  return { blobs, unit };
}

/** Cuts matching black bars off the top and bottom (a 16:9 game on a taller screen), so sizes follow the game's height. */
function withoutBars(shot: Img): Img {
  const { width: w, height: h, data: d } = shot;
  const black = (y: number) => {
    let sum = 0;
    for (let i = y * w * 4; i < (y + 1) * w * 4; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
    return sum < 36 * w;
  };
  let top = 0, bottom = 0;
  while (top < h / 3 && black(top)) top++;
  while (bottom < h / 3 && black(h - 1 - bottom)) bottom++;
  if (top < h * 0.02 || Math.abs(top - bottom) > h * 0.01) return shot;
  return { width: w, height: h - top - bottom, data: d.subarray(top * w * 4, (h - bottom) * w * 4) };
}

/** The bus route in map px, start to end, or why there isn't one. */
export function findRoute(screenshot: Img, ref: Img, mapSize: number): RouteShot {
  const shot = withoutBars(screenshot);
  const fit = locateMap(shot, ref, mapSize);
  if (!(fit.score >= MIN_MATCH)) return { ok: false, reason: "no-map", fit };
  const { blobs, unit } = chevrons(shot, ref, mapSize, fit);
  if (blobs.length < 5) return { ok: false, reason: "no-route", fit };

  // The line through the most chevrons: every pair of blobs is a candidate.
  const tol = 4 * unit;
  let bestCount = 0, bi = 0, bj = 1;
  for (let i = 0; i < blobs.length; i++) for (let j = i + 1; j < blobs.length; j++) {
    const a = blobs[i], b = blobs[j], L = Math.hypot(b.cx - a.cx, b.cy - a.cy);
    if (L < 40 * unit) continue;
    const nx = -(b.cy - a.cy) / L, ny = (b.cx - a.cx) / L;
    let c = 0;
    for (const q of blobs) if (Math.abs((q.cx - a.cx) * nx + (q.cy - a.cy) * ny) < tol) c++;
    if (c > bestCount) { bestCount = c; bi = i; bj = j; }
  }
  if (bestCount < 5) return { ok: false, reason: "no-route", fit };
  const A0 = blobs[bi], B0 = blobs[bj], L0 = Math.hypot(B0.cx - A0.cx, B0.cy - A0.cy);
  let on = blobs.filter((q) => Math.abs((q.cx - A0.cx) * -(B0.cy - A0.cy) / L0 + (q.cy - A0.cy) * (B0.cx - A0.cx) / L0) < tol);

  // Least-squares line through them (principal axis).
  const mean = (f: (b: Blob) => number) => on.reduce((s, b) => s + f(b), 0) / on.length;
  const mx = mean((b) => b.cx), my = mean((b) => b.cy);
  const sxx = mean((b) => (b.cx - mx) ** 2), syy = mean((b) => (b.cy - my) ** 2), sxy = mean((b) => (b.cx - mx) * (b.cy - my));
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(ang), uy = Math.sin(ang);
  const along = (b: Blob) => (b.cx - mx) * ux + (b.cy - my) * uy;

  // The longest unbroken run of chevrons: a gap of more than four spacings (and 200 px at 1080p) ends it, since a location label can hide a few.
  on.sort((p, q) => along(p) - along(q));
  const gaps = on.slice(1).map((b, i) => along(b) - along(on[i]));
  const spacing = median(gaps);
  let runStart = 0, bestRun = [0, 0];
  for (let i = 1; i <= on.length; i++) {
    if (i === on.length || gaps[i - 1] > Math.max(4 * spacing, 200 * unit)) {
      if (i - runStart > bestRun[1] - bestRun[0]) bestRun = [runStart, i];
      runStart = i;
    }
  }
  on = on.slice(bestRun[0], bestRun[1]);
  if (on.length < 5) return { ok: false, reason: "no-route", fit };
  // A stretched screen stretches the spacing too, by how horizontal the line is.
  // A stretched screen stretches the spacing too, by how horizontal the line is.
  const ts = on.map(along), g = grid(ts, unit / Math.hypot(ux / fit.aspect, uy));
  if (g.score < MIN_GRID) return { ok: false, reason: "no-route", fit };

  // Direction: a chevron is wide at the back and narrow at the tip, so within each one, distance from the line
  // shrinks toward the front. Positive: the wide end faces +u, so the bus travels toward -u.
  const W = shot.width;
  let shape = 0;
  for (const b of on) {
    const t0 = along(b), p0 = Math.abs((b.cx - mx) * -uy + (b.cy - my) * ux);
    for (const p of b.px) {
      const x = p % W, y = (p - x) / W;
      const t = (x - mx) * ux + (y - my) * uy - t0, d = Math.abs((x - mx) * -uy + (y - my) * ux) - p0;
      shape += t * d;
    }
  }
  const dir = shape > 0 ? -1 : 1;
  const last = lastChevron(shot, ref, mapSize, fit, ts, g, (t, across) => ({ x: mx + ux * t - uy * across, y: my + uy * t + ux * across }), dir, unit);
  const start = (dir > 0 ? ts[0] : ts[ts.length - 1]) - (dir * g.step) / 2, end = last + (dir * g.step) / 2;
  const toMap = (t: number): Pt => ({ x: (mx + ux * t - fit.ox) / (fit.s * fit.aspect), y: (my + uy * t - fit.oy) / fit.s });
  return { ok: true, a: toMap(start), b: toMap(end), fit, chevrons: on.length };
}
