import test from "node:test";
import assert from "node:assert/strict";
import { liveMap, MAPS, OASIS } from "./maps.ts";
import { confidence, physicsFor, solve, worldToPx } from "./model.ts";

test("every live map has a page slug, its images, and named locations on the image", () => {
  for (const m of MAPS) {
    if (m.status !== "live") continue;
    assert.equal(liveMap(m.slug)?.name, m.name);
    assert.ok(m.pois.length >= 5, `${m.name}: ${m.pois.length} named locations`);
    for (const p of m.pois) {
      const q = worldToPx(p.x, p.y, m.geo);
      assert.ok(q.x > 0 && q.x < m.geo.size && q.y > 0 && q.y < m.geo.size, `${m.name}: ${p.name} is off the image`);
    }
    for (const n of m.example.spots) assert.ok(m.pois.some((p) => p.name === n), `${m.name}: example spot ${n} isn't a named location`);
  }
});

test("Reload Oasis: 1.4995 m per pixel, so the 75 m/s bus crosses at about 50 px/s", () => {
  const p = physicsFor(OASIS.geo);
  assert.ok(Math.abs(p.metresPerPx - 1.4995) < 1e-3);
  assert.ok(Math.abs(p.busPxPerSec - 50.03) < 0.2, `${p.busPxPerSec}`);
});

test("Reload Oasis: its example plans, and confidence carries the unconfirmed scale", () => {
  const p = physicsFor(OASIS.geo), poi = OASIS.pois.find((x) => x.name === OASIS.example.spots[0])!;
  const plan = solve(OASIS.example.a, OASIS.example.b, { ...worldToPx(poi.x, poi.y, OASIS.geo), h: 20, name: poi.name }, p);
  assert.ok(plan && plan.total > 20 && plan.total < 120, `${plan?.total}`);
  const c = confidence(plan!.d / p.metresPerPx, 20, true, p);
  assert.ok(c.parts.scale > 0 && c.parts.terrain > 0);
});
