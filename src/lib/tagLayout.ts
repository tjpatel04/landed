/**
 * Where to put the small labels beside the map markers (Jump, Glider, Dive, Cut, Start, End) so they don't cover each
 * other, the place names, the markers or the flight line. Everything is in screen pixels.
 */
export type Rect = { x: number; y: number; w: number; h: number };
/** Something a label should avoid. `weight` is how bad covering it is: a place name matters less than a marker. */
export type Obstacle = Rect & { weight?: number };
export type TagItem = { at: { x: number; y: number }; r: number; text: string };

export const TAG_H = 18;
/** Labels are short and set in one small font, so a width per letter is close enough. */
export const tagWidth = (text: string) => text.length * 6 + 12;

export const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** A square around a point, for markers and sampled lines. */
export const around = (p: { x: number; y: number }, r: number, weight = 1): Obstacle => ({ x: p.x - r, y: p.y - r, w: 2 * r, h: 2 * r, weight });

/**
 * Places each label in turn, in the order given, at whichever of eight spots around its marker covers the least.
 * Returns each label's top-left corner relative to its marker.
 */
export function placeTags(items: TagItem[], obstacles: Obstacle[], bounds: Rect): { x: number; y: number; rect: Rect }[] {
  const placed: Obstacle[] = [];
  return items.map(({ at, r, text }) => {
    const w = tagWidth(text), h = TAG_H, g = r + 4;
    // Right and left first: they read best. Then above, below and the corners.
    const spots = [[g, -h / 2], [-g - w, -h / 2], [-w / 2, -g - h], [-w / 2, g], [g * 0.7, -g * 0.7 - h], [-g * 0.7 - w, -g * 0.7 - h], [g * 0.7, g * 0.7], [-g * 0.7 - w, g * 0.7]];
    let best = { x: spots[0][0], y: spots[0][1], score: Infinity };
    spots.forEach(([dx, dy], i) => {
      const rect = { x: at.x + dx, y: at.y + dy, w, h };
      let score = i * 2; // a small nudge towards the earlier, tidier spots
      for (const o of obstacles) score += overlap(rect, o) * (o.weight ?? 1);
      for (const o of placed) score += overlap(rect, o) * 3;
      const inside = overlap(rect, bounds);
      score += (w * h - inside) * 4; // off the edge of the map is worst
      if (score < best.score) best = { x: dx, y: dy, score };
    });
    const rect = { x: at.x + best.x, y: at.y + best.y, w, h };
    placed.push(rect);
    return { x: best.x, y: best.y, rect };
  });
}
