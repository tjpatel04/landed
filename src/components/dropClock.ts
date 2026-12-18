"use client";
import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * One clock for the whole drop: seconds since the bus left its start.
 * The map, the timeline and the plan steps all read it, so they always show the same moment.
 * Frame listeners write to the DOM directly, so playback never re-renders React.
 */
export type DropClock = ReturnType<typeof createClock>;
export const SPEEDS = [1, 2, 4] as const;

export function createClock() {
  let t = 0, duration = 30, from = 0, playing = false, speed: number = 2, raf = 0, last = 0, hold = 0;
  const frames = new Set<(t: number) => void>(), states = new Set<() => void>();
  let snap = { playing, speed };
  const changed = () => { snap = { playing, speed }; states.forEach((f) => f()); };
  const draw = () => frames.forEach((f) => f(t));
  const tick = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (hold > 0) {
      hold -= dt;
      if (hold <= 0) t = from;
    } else {
      t += dt * speed;
      // Rest on the landing for a moment, then loop back to just before the first jump.
      if (t >= duration) { t = duration; hold = 1.4; }
    }
    draw();
    raf = requestAnimationFrame(tick);
  };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  return {
    get t() { return t; },
    get duration() { return duration; },
    /** Sets the playable range. Playback loops from `start` to `end`. */
    range(start: number, end: number) { from = Math.max(0, start); duration = Math.max(end, from + 1); if (t > duration) t = duration; draw(); },
    seek(v: number) { t = Math.min(duration, Math.max(0, v)); hold = 0; draw(); },
    play() { if (playing) return; if (t >= duration) t = from; playing = true; hold = 0; last = performance.now(); raf = requestAnimationFrame(tick); changed(); },
    pause() { if (!playing) return; playing = false; stop(); changed(); },
    toggle() { if (playing) this.pause(); else this.play(); },
    cycleSpeed() { speed = SPEEDS[(SPEEDS.indexOf(speed as 1) + 1) % SPEEDS.length]; changed(); },
    onFrame(f: (t: number) => void) { frames.add(f); f(t); return () => { frames.delete(f); }; },
    subscribe(f: () => void) { states.add(f); return () => { states.delete(f); }; },
    snapshot: () => snap,
    dispose() { stop(); frames.clear(); states.clear(); },
  };
}

const SERVER = { playing: false, speed: 2 };
export function useClockState(c: DropClock) {
  return useSyncExternalStore(c.subscribe, c.snapshot, () => SERVER);
}

export function useClock() {
  const [clock] = useState(createClock);
  useEffect(() => () => clock.dispose(), [clock]);
  return clock;
}
