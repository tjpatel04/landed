import type { Pt } from "./model";

/**
 * Ground height across the map, from the Vega landscape heightmap (build 44.00).
 *
 * The grid is 512 x 512 cells, and each cell covers 4 x 4 map pixels (about 6 m).
 * Each value v means v * STEP - OFFSET metres: -30 to 252 m in 1.1 m steps. NODATA marks map outside the heightmap.
 * Rivers and lakes hold their water surface, not the bed under it.
 * Terrain only: rooftops and other buildings are not in it.
 */
export const TERRAIN = { url: "/maps/fortnite-infinite-height.png", size: 512, cell: 4, offset: 30, step: 10 / 9, nodata: 255 } as const;
export const MIN_HEIGHT = -TERRAIN.offset;
export const MAX_HEIGHT = Math.round(254 * TERRAIN.step - TERRAIN.offset);
const metres = (v: number) => v * TERRAIN.step - TERRAIN.offset;

export type HeightGrid = Uint8Array;

const value = (g: HeightGrid, i: number, j: number) => g[Math.min(TERRAIN.size - 1, Math.max(0, j)) * TERRAIN.size + Math.min(TERRAIN.size - 1, Math.max(0, i))];

/** Ground height in metres at a map point. Blends the four nearest cells, and returns null off the heightmap. */
export function heightAt(g: HeightGrid, p: Pt): number | null {
  const gx = p.x / TERRAIN.cell - 0.5, gy = p.y / TERRAIN.cell - 0.5;
  const i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j;
  const corners = [[i, j, (1 - fx) * (1 - fy)], [i + 1, j, fx * (1 - fy)], [i, j + 1, (1 - fx) * fy], [i + 1, j + 1, fx * fy]] as const;
  let sum = 0, weight = 0;
  for (const [ci, cj, w] of corners) {
    const v = value(g, ci, cj);
    if (v === TERRAIN.nodata) continue;
    sum += metres(v) * w;
    weight += w;
  }
  // Near the edge of the heightmap, use whichever neighbours have data, but only if they make up most of the blend.
  return weight > 0.35 ? sum / weight : null;
}

/** Ground heights at evenly spaced points from a to b. Null where the heightmap has no data. */
export function profile(g: HeightGrid, a: Pt, b: Pt, steps = 48): (number | null)[] {
  return Array.from({ length: steps + 1 }, (_, i) => heightAt(g, { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps }));
}

/** Browser only. Fetches and decodes the grid. Resolves null when anything fails, so callers fall back cleanly. */
export async function loadTerrain(url: string = TERRAIN.url): Promise<HeightGrid | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    // Colour conversion would change the stored values, so it is switched off.
    const bitmap = await createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = TERRAIN.size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true, colorSpace: "srgb" });
    if (!ctx || bitmap.width !== TERRAIN.size) return null;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const rgba = ctx.getImageData(0, 0, TERRAIN.size, TERRAIN.size).data;
    const grid = new Uint8Array(TERRAIN.size * TERRAIN.size);
    for (let k = 0; k < grid.length; k++) grid[k] = rgba[k * 4];
    return grid;
  } catch {
    return null;
  }
}

/** Shaded relief for the map overlay: low ground teal, high ground warm, lit from the north-west. */
export function relief(g: HeightGrid): ImageData {
  const n = TERRAIN.size, out = new ImageData(n, n), d = out.data;
  const stops: [number, [number, number, number]][] = [[-30, [18, 70, 96]], [2, [40, 150, 140]], [25, [120, 190, 110]], [60, [222, 200, 110]], [110, [214, 128, 80]], [180, [236, 236, 240]]];
  const tint = (m: number) => {
    for (let s = 1; s < stops.length; s++) {
      if (m <= stops[s][0] || s === stops.length - 1) {
        const [h0, c0] = stops[s - 1], [h1, c1] = stops[s], f = Math.min(1, Math.max(0, (m - h0) / (h1 - h0)));
        return c0.map((c, i) => c + (c1[i] - c) * f);
      }
    }
    return stops[0][1];
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i, v = g[k];
      if (v === TERRAIN.nodata) continue;
      const at = (a: number, b: number) => { const w = value(g, a, b); return w === TERRAIN.nodata ? v : w; };
      // Cells are about 6 m wide. Exaggerate slope a little so small hills still read.
      const dx = ((at(i + 1, j) - at(i - 1, j)) * TERRAIN.step) / 12 * 2.2, dy = ((at(i, j + 1) - at(i, j - 1)) * TERRAIN.step) / 12 * 2.2;
      const shade = Math.max(0, Math.min(1, 0.72 + (-dx - dy) * 0.5 / Math.sqrt(1 + dx * dx + dy * dy)));
      const [r, gg, b] = tint(metres(v));
      d[k * 4] = r * shade; d[k * 4 + 1] = gg * shade; d[k * 4 + 2] = b * shade; d[k * 4 + 3] = 255;
    }
  }
  return out;
}
