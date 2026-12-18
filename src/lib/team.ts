import type { Pt, Spot } from "./model";

export const MODES = [
  { label: "Solo", size: 1 },
  { label: "Duos", size: 2 },
  { label: "Trios", size: 3 },
  { label: "Squads", size: 4 },
] as const;
export const MAX_PLAYERS = 4;

export type Slots = (Spot | null)[];
export type Phase = "start" | "end" | "spot" | "ready";
export type Plan = { a: Pt | null; b: Pt | null; spots: Slots; active: number };

export const empty = (size = 1): Plan => ({ a: null, b: null, spots: Array(size).fill(null), active: 0 });

/** What the map is waiting for. Worked out from the plan, so it can't fall out of step. */
export function phaseOf(p: Plan): Phase {
  if (!p.a) return "start";
  if (!p.b) return "end";
  return p.spots[p.active] ? "ready" : "spot";
}

const firstEmpty = (spots: Slots) => spots.findIndex((s) => !s);

/** Changes team size, keeping any spots already chosen, and selects whoever still needs one. */
export function setSize(p: Plan, size: number): Plan {
  const n = Math.min(MAX_PLAYERS, Math.max(1, Math.round(size)));
  const spots: Slots = Array.from({ length: n }, (_, i) => p.spots[i] ?? null);
  const open = firstEmpty(spots);
  return { ...p, spots, active: open >= 0 ? open : Math.min(p.active, n - 1) };
}

/** Puts a spot on one player, then moves on to the next player without one. */
export function place(p: Plan, spot: Spot, player = p.active): Plan {
  const spots = p.spots.map((s, i) => (i === player ? spot : s));
  const open = firstEmpty(spots);
  return { ...p, spots, active: open >= 0 ? open : player };
}

/** A map click: bus start, then bus end, then the selected player's spot. */
export function clickMap(p: Plan, at: Pt, spot: Spot): Plan {
  if (!p.a) return { ...p, a: at };
  if (!p.b) return { ...p, b: at };
  return place(p, spot);
}
