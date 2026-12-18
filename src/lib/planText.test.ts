import test from "node:test";
import assert from "node:assert/strict";
import { lastStopAt, solve } from "./model.ts";
import { planSteps } from "./planText.ts";

const a = { x: 1720, y: 170 }, b = { x: 180, y: 1830 };

test("plan steps: the bus clock first, landing last, times in order", () => {
  for (const spot of [{ x: 1150, y: 1000, h: 25, name: "Near" }, { x: 600, y: 1700, h: 25, name: "Far" }, { x: 1500, y: 1200, h: 25, name: "Off the line" }]) {
    const plan = solve(a, b, spot)!;
    const steps = planSteps(plan, spot.name, lastStopAt(a, b, plan));
    assert.equal(steps[0].title, `Jump when the bus clock shows ${Math.floor(lastStopAt(a, b, plan))} s`);
    assert.match(steps.at(-1)!.title, /^Land \d+\.\d s after you jump$/);
    assert.ok(steps.at(-1)!.text.includes(spot.name));
    for (let i = 1; i < steps.length; i++) assert.ok(steps[i].at >= steps[i - 1].at, `${spot.name}: step ${i} goes back in time`);
  }
});

test("plan steps: a landmark names where to dive or pull", () => {
  const spot = { x: 300, y: 900, h: 25, name: "Far off" };
  const plan = solve(a, b, spot)!;
  const steps = planSteps(plan, spot.name, lastStopAt(a, b, plan), { landmark: "Peely's Point" });
  assert.ok(plan.descent.earlyPull, "this spot is far enough to glide first, then dive");
  assert.ok(steps.some((s) => s.title.endsWith("over Peely's Point")));
});
