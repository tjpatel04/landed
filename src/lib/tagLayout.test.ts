import test from "node:test";
import assert from "node:assert/strict";
import { around, overlap, placeTags, tagWidth } from "./tagLayout.ts";

const bounds = { x: 0, y: 0, w: 800, h: 800 };

test("tag layout: two labels on nearby markers don't overlap", () => {
  const [a, b] = placeTags([{ at: { x: 400, y: 400 }, r: 5, text: "Glider" }, { at: { x: 420, y: 404 }, r: 5, text: "Cut" }], [], bounds);
  assert.equal(overlap(a.rect, b.rect), 0);
});

test("tag layout: a label steps off a place name and a marker beside it", () => {
  const name = { x: 409, y: 390, w: 80, h: 20 };
  const [t] = placeTags([{ at: { x: 400, y: 400 }, r: 5, text: "Glider" }], [name, around({ x: 400 + 9 + tagWidth("Glider"), y: 400 }, 6)], bounds);
  assert.equal(overlap(t.rect, name), 0);
});

test("tag layout: a label near the edge stays on the map", () => {
  const [t] = placeTags([{ at: { x: 795, y: 5 }, r: 5, text: "Jump · bus clock 12s" }], [], bounds);
  assert.equal(overlap(t.rect, bounds), t.rect.w * t.rect.h);
});
