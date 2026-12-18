import test from "node:test";
import assert from "node:assert/strict";
import { clickMap, empty, MODES, phaseOf, place, setSize } from "./team.ts";

const spot = (n: number) => ({ x: n, y: n, h: 0, name: "" });
const at = { x: 1, y: 1 };

test("every mode gives the right number of players", () => {
  for (const m of MODES) assert.equal(setSize(empty(), m.size).spots.length, m.size);
  assert.deepEqual(MODES.map((m) => m.size), [1, 2, 3, 4]);
});

test("solo flow takes three clicks", () => {
  let p = empty();
  assert.equal(phaseOf(p), "start");
  p = clickMap(p, at, spot(0));
  assert.equal(phaseOf(p), "end");
  p = clickMap(p, at, spot(0));
  assert.equal(phaseOf(p), "spot");
  p = clickMap(p, at, spot(5));
  assert.equal(phaseOf(p), "ready");
  assert.equal(p.spots[0]?.x, 5);
});

test("each click in trios goes to the next player without a spot", () => {
  let p = setSize({ ...empty(), a: at, b: at }, 3);
  for (const [i, n] of [[0, 10], [1, 20], [2, 30]]) {
    assert.equal(p.active, i);
    assert.equal(phaseOf(p), "spot");
    p = clickMap(p, at, spot(n));
  }
  assert.equal(phaseOf(p), "ready");
  assert.deepEqual(p.spots.map((s) => s?.x), [10, 20, 30]);
});

test("a map click moves the selected player once everyone has a spot", () => {
  let p = setSize({ ...empty(), a: at, b: at }, 2);
  p = clickMap(clickMap(p, at, spot(1)), at, spot(2));
  p = clickMap({ ...p, active: 0 }, at, spot(9));
  assert.deepEqual(p.spots.map((s) => s?.x), [9, 2]);
  assert.equal(p.active, 0);
});

test("switching team size keeps spots and asks only for what's missing", () => {
  let p = place({ ...empty(), a: at, b: at }, spot(7));
  p = setSize(p, 3);
  assert.equal(p.spots[0]?.x, 7);
  assert.equal(p.active, 1);
  assert.equal(phaseOf(p), "spot");
  p = setSize(p, 1);
  assert.equal(p.active, 0);
  assert.equal(phaseOf(p), "ready");
});

test("sizes outside the allowed range are limited", () => {
  assert.equal(setSize(empty(), 99).spots.length, 4);
  assert.equal(setSize(empty(), -2).spots.length, 1);
});
