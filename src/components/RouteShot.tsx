"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CalcMap } from "@/lib/maps";
import { clamp, type Pt } from "@/lib/model";
import type { RouteShot as Result } from "@/lib/routeShot";
import type { ShotRequest } from "./routeShot.worker";
import s from "./calc.module.css";

export type ShotState =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "done"; chevrons: number }
  | { kind: "error"; reason: "no-map" | "no-route" | "unreadable" | "unsupported" };

/** What to tell the player when a screenshot doesn't work, and what to try instead. */
export const SHOT_ERROR: Record<Extract<ShotState, { kind: "error" }>["reason"], string> = {
  "no-map": "Couldn't find the map in that picture. Open the full map, zoomed all the way out, and screenshot the whole screen.",
  "no-route": "Found the map, but not the bus line. Screenshot it on the spawn island or in the bus, while the line still shows.",
  unreadable: "Couldn't open that image. Try a PNG or JPG screenshot.",
  unsupported: "This browser can't read screenshots. Click the start and end of the line instead.",
};

/**
 * Reads the bus route off a screenshot of the in-game map, in a worker so the page stays responsive.
 * Screenshots can be pasted anywhere on the page, dropped on the map, or picked with `read`.
 */
export function useRouteShot(map: CalcMap, onRoute: (a: Pt, b: Pt) => void) {
  const [state, setState] = useState<ShotState>({ kind: "idle" });
  const worker = useRef<Worker | null>(null);
  const done = useRef(onRoute);
  useEffect(() => { done.current = onRoute; }, [onRoute]);
  useEffect(() => () => worker.current?.terminate(), []);

  const read = useCallback((file: Blob) => {
    if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") { setState({ kind: "error", reason: "unsupported" }); return; }
    if (!file.type.startsWith("image/")) { setState({ kind: "error", reason: "unreadable" }); return; }
    // A new screenshot cancels one still being read.
    worker.current?.terminate();
    const w = new Worker(new URL("./routeShot.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    setState({ kind: "busy" });
    w.onmessage = (e: MessageEvent<Result | { ok: false; reason: "unreadable" }>) => {
      const r = e.data;
      w.terminate();
      if (worker.current === w) worker.current = null;
      if (!r.ok) { setState({ kind: "error", reason: r.reason }); return; }
      const c = (p: Pt) => ({ x: clamp(p.x, 0, map.geo.size), y: clamp(p.y, 0, map.geo.size) });
      done.current(c(r.a), c(r.b));
      setState({ kind: "done", chevrons: r.chevrons });
    };
    w.onerror = () => { w.terminate(); setState({ kind: "error", reason: "unreadable" }); };
    w.postMessage({ file, mapUrl: map.image, mapSize: map.geo.size } satisfies ShotRequest);
  }, [map]);

  // Paste anywhere on the page, unless the player is typing in a field.
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.kind === "file" && i.type.startsWith("image/"));
      const file = item?.getAsFile();
      if (file) { e.preventDefault(); read(file); }
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [read]);

  const reset = useCallback(() => setState({ kind: "idle" }), []);
  return { state, read, reset };
}

/** "Use a screenshot": opens the file picker (on phones, the photo library). */
export function ShotButton({ onFile, busy, className }: { onFile: (f: Blob) => void; busy: boolean; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={className ?? s.btn} onClick={() => input.current?.click()} disabled={busy} aria-busy={busy}>
        {busy ? "Reading screenshot…" : "Use a screenshot"}
      </button>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
    </>
  );
}
