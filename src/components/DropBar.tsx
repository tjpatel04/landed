"use client";
import Link from "next/link";
import type { Confidence, Plan } from "@/lib/model";
import type { Step } from "@/lib/planText";
import { Num } from "./CalcParts";
import s from "./dropbar.module.css";

/** Seconds of bus ride shown before the jump, and of standing still after landing, when the map replays a drop. */
export const LEAD = 3, TAIL = 1.2;
export const windowOf = (p: Plan) => [p.busTime - LEAD, p.total + TAIL] as const;

/**
 * The drop at a glance: when to jump, what happens after, and how sure we are. Each cell is a step of the plan beside
 * the map, cut down, so the two always say the same thing.
 */
export function DropBar({ steps, color, conf, who }: { steps: Step[]; color: string; conf: Confidence; who: string }) {
  const cells = steps.filter((st) => st.bar).map((st) => st.bar!);
  return (
    <div className={s.hud} style={{ "--c": color, "--n": cells.length } as React.CSSProperties} data-n={cells.length} aria-live="polite">
      {cells.map((c, i) => (
        <div key={c.label} className={s.stat} data-hot={i === 0}>
          <span className={s.k}>{c.label}</span>
          {c.value != null ? <b><Num value={c.value} digits={i === 0 ? 0 : 1} /><i>s</i></b> : <b className={s.word}>{c.word}</b>}
          <span className={s.sub}>{i === 0 ? (who === "You" ? "\"Last stop in\" timer" : who) : c.word ? c.note : "after you jump"}</span>
        </div>
      ))}
      <Link href="/accuracy#confidence" className={s.conf} data-level={conf.level}
        title={`The fastest possible drop here is accurate to about ${conf.seconds.toFixed(1)} seconds.`}>
        <span className={s.k}>Confidence</span>
        <b><i className={s.meter} aria-hidden="true"><i /><i /><i /></i>{conf.level}</b>
        <span className={s.sub}>±{conf.seconds.toFixed(1)} s</span>
      </Link>
    </div>
  );
}
