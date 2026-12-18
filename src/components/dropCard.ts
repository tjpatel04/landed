/**
 * The phone card: a picture of the plan to keep on your phone (or a second screen) while you play. The route and
 * paths on the map, then for each player the bus clock to jump at and every step, in the same words as the panel.
 * Drawn on a canvas, so it saves to the photo library and works offline.
 */
import type { CalcMap } from "@/lib/maps";
import type { Plan, Pt } from "@/lib/model";
import type { Step } from "@/lib/planText";

export type CardPlayer = { label: string; place: string; color: string; plan: Plan; spot: Pt; steps: Step[]; plusMinus: number };

const W = 1080, PAD = 64;

function wrap(g: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width > width && line) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

const loadImage = (src: string) => new Promise<HTMLImageElement>((ok, fail) => {
  const im = new Image();
  im.onload = () => ok(im);
  im.onerror = fail;
  im.src = src;
});

/** The part of the map the card shows: every jump, path and spot, padded, at 3:2. */
function cropOf(players: CardPlayer[], size: number) {
  const pts = players.flatMap((p) => [p.plan.jump, p.plan.dive, p.plan.deploy, p.spot]);
  let x0 = Math.min(...pts.map((p) => p.x)), x1 = Math.max(...pts.map((p) => p.x));
  let y0 = Math.min(...pts.map((p) => p.y)), y1 = Math.max(...pts.map((p) => p.y));
  const pad = Math.max(120, 0.25 * Math.max(x1 - x0, y1 - y0));
  x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
  // Widen to 3:2, then keep it on the map.
  let w = Math.max(x1 - x0, ((y1 - y0) * 3) / 2), h = (w * 2) / 3;
  if (w > size) { w = size; h = (w * 2) / 3; }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const x = Math.min(size - w, Math.max(0, cx - w / 2)), y = Math.min(size - h, Math.max(0, cy - h / 2));
  return { x, y, w, h };
}

export async function renderCard({ map, a, b, players, font, disclaimer, site }: {
  map: CalcMap; a: Pt; b: Pt; players: CardPlayer[]; font: string; disclaimer: string; site: string;
}): Promise<Blob> {
  const scratch = document.createElement("canvas").getContext("2d")!;
  const f = (size: number, weight = 400) => `${weight} ${size}px ${font}`;
  const textW = W - 2 * PAD - 36;

  // Measure first, so the card is exactly as tall as its content.
  scratch.font = f(26);
  const legal = wrap(scratch, disclaimer, W - 2 * PAD);
  const mapH = (W * 2) / 3;
  const blockH = (p: CardPlayer) => 132 + (p.steps.length - 1) * 58;
  const H = 150 + mapH + 40 + players.reduce((s, p) => s + blockH(p) + 28, 0) + 30 + legal.length * 34 + 24;

  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#0b0d12"; g.fillRect(0, 0, W, H);

  // Header: the site, the map and its mode.
  g.fillStyle = "#fff"; g.font = f(44, 600); g.fillText(site, PAD, 92);
  g.fillStyle = "#9aa0aa"; g.font = f(30);
  g.textAlign = "right"; g.fillText(`${map.name} · ${map.mode}`, W - PAD, 92); g.textAlign = "left";

  // The map, cropped to the drop, with the bus line and each path.
  const im = await loadImage(map.image);
  const c = cropOf(players, map.geo.size), k = W / c.w, top = 150;
  const at = (p: Pt) => ({ x: (p.x - c.x) * k, y: top + (p.y - c.y) * k });
  g.save();
  g.beginPath(); g.rect(0, top, W, mapH); g.clip();
  const ik = im.naturalWidth / map.geo.size;
  g.drawImage(im, c.x * ik, c.y * ik, c.w * ik, c.h * ik, 0, top, W, mapH);
  g.fillStyle = "rgba(11,13,18,.18)"; g.fillRect(0, top, W, mapH);
  const A = at(a), B = at(b);
  g.lineCap = "round";
  g.strokeStyle = "rgba(0,0,0,.45)"; g.lineWidth = 10; g.beginPath(); g.moveTo(A.x, A.y); g.lineTo(B.x, B.y); g.stroke();
  // The bus route in neon blue, as in the calculator; flights stay in each player's colour.
  g.save(); g.shadowColor = "#22d8ff"; g.shadowBlur = 14;
  g.strokeStyle = "#22d8ff"; g.lineWidth = 5; g.beginPath(); g.moveTo(A.x, A.y); g.lineTo(B.x, B.y); g.stroke(); g.restore();
  // Arrows along the bus line, the way the bus goes.
  const L = Math.hypot(B.x - A.x, B.y - A.y), ux = (B.x - A.x) / L, uy = (B.y - A.y) / L;
  g.fillStyle = "#fff";
  for (let t = 90; t < L; t += 180) {
    const x = A.x + ux * t, y = A.y + uy * t;
    g.beginPath(); g.moveTo(x + ux * 16, y + uy * 16); g.lineTo(x - ux * 10 - uy * 12, y - uy * 10 + ux * 12); g.lineTo(x - ux * 10 + uy * 12, y - uy * 10 - ux * 12); g.closePath(); g.fill();
  }
  for (const p of players) {
    const J = at(p.plan.jump), S = at(p.spot);
    g.strokeStyle = "rgba(0,0,0,.5)"; g.lineWidth = 12; g.beginPath(); g.moveTo(J.x, J.y); g.lineTo(S.x, S.y); g.stroke();
    g.strokeStyle = p.color; g.lineWidth = 7; g.beginPath(); g.moveTo(J.x, J.y); g.lineTo(S.x, S.y); g.stroke();
    g.fillStyle = "#fff"; g.strokeStyle = p.color; g.lineWidth = 7; g.beginPath(); g.arc(J.x, J.y, 15, 0, 7); g.fill(); g.stroke();
    g.fillStyle = p.color; g.strokeStyle = "#fff"; g.lineWidth = 5; g.beginPath(); g.arc(S.x, S.y, 18, 0, 7); g.fill(); g.stroke();
  }
  g.restore();

  // One block per player: who and where, the jump in big type, then each step.
  let y = top + mapH + 40;
  for (const p of players) {
    const h = blockH(p);
    g.fillStyle = "#151922"; g.beginPath(); g.roundRect(PAD - 24, y, W - 2 * PAD + 48, h, 24); g.fill();
    g.fillStyle = p.color; g.beginPath(); g.roundRect(PAD - 24, y, 10, h, [24, 0, 0, 24]); g.fill();
    g.fillStyle = "#9aa0aa"; g.font = f(28);
    g.fillText(`${p.label} · ${p.place} · ±${p.plusMinus.toFixed(1)} s`, PAD + 12, y + 46);
    const [jump, ...rest] = p.steps;
    g.fillStyle = "#fff"; g.font = f(46, 600);
    g.fillText(jump.title, PAD + 12, y + 104, textW);
    g.font = f(32);
    rest.forEach((st, i) => {
      g.fillStyle = p.color; g.font = f(32, 600); g.fillText(String(i + 2), PAD + 12, y + 162 + i * 58);
      g.fillStyle = "#e6e8ec"; g.font = f(32); g.fillText(st.title, PAD + 56, y + 162 + i * 58, textW - 44);
    });
    y += h + 28;
  }

  // The notice the map image needs, and where to find the plan again.
  y += 12;
  g.fillStyle = "#6b7280"; g.font = f(26);
  for (const line of legal) { g.fillText(line, PAD, y); y += 34; }

  return new Promise((ok, fail) => canvas.toBlob((bl) => (bl ? ok(bl) : fail(new Error("no image"))), "image/png"));
}
