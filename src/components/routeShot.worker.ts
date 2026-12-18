/// <reference lib="webworker" />
/**
 * Reads the bus route off a pasted screenshot, off the main thread. The screenshot never leaves the browser.
 * In: { file, mapUrl, mapSize }. Out: a RouteShot, or { ok: false, reason: "unreadable" }.
 */
import { findRoute, type Img } from "@/lib/routeShot";

export type ShotRequest = { file: Blob; mapUrl: string; mapSize: number };

/** Our map at 1024 px: enough to match against and to compare colours, at a quarter of the work. */
const REF_PX = 1024;
/** Bigger screenshots are shrunk to 1440 px tall first: chevron sizes are set for screens around 1080 px. */
const MAX_H = 1440;
const refs = new Map<string, Promise<Img>>();

function pixels(src: ImageBitmap, w: number, h: number): Img {
  const c = new OffscreenCanvas(w, h), g = c.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  g.drawImage(src, 0, 0, w, h);
  return g.getImageData(0, 0, w, h);
}

const loadRef = (url: string) => {
  let p = refs.get(url);
  if (!p) {
    p = fetch(url).then((r) => r.blob()).then(createImageBitmap).then((b) => pixels(b, REF_PX, REF_PX));
    refs.set(url, p);
  }
  return p;
};

self.onmessage = async (e: MessageEvent<ShotRequest>) => {
  const { file, mapUrl, mapSize } = e.data;
  try {
    const [bmp, ref] = await Promise.all([createImageBitmap(file), loadRef(mapUrl)]);
    const k = Math.min(1, MAX_H / bmp.height);
    const shot = pixels(bmp, Math.round(bmp.width * k), Math.round(bmp.height * k));
    bmp.close();
    // The result is in our map's px, whatever size the reference was loaded at.
    self.postMessage(findRoute(shot, ref, mapSize));
  } catch {
    self.postMessage({ ok: false, reason: "unreadable" });
  }
};
