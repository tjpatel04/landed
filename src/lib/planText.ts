import { glidesAllTheWay, type Plan } from "./model.ts";

/**
 * One instruction: a short title, the detail under it, and when it happens, in seconds after the jump.
 * `bar` is the same step cut down for the row of numbers under the map: a label and either a time after the jump or
 * a word. Steps without one are only in the full plan.
 */
export type Bar = { label: string; value?: number; word?: string; note?: string };
export type Step = { title: string; text: string; at: number; bar?: Bar };
type Row = [string, string, number, Bar?];
export type Cues = { landmark?: string; ridge?: number };

const sec = (v: number) => v.toFixed(1);

/**
 * The drop, as steps to follow: shared by the plan panel and the phone card, so they always say the same thing.
 * `lastStop` is the bus clock at the jump, `place` the landing spot's name.
 */
export function planSteps(plan: Plan, place: string, lastStop: number, { landmark, ridge }: Cues = {}): Step[] {
  const d = plan.descent;
  const pulled = d.pullAt > 0, long = pulled || d.holdExtra > 0.3;
  // At the edge of reach the dive is only a few seconds before the glider opens again: simply glide all the way.
  const glideAll = glidesAllTheWay(d);
  const ridgeNote = !ridge ? "" : long ? " High ground on the way may open it early. That's fine." : " High ground on the way may open it early. If it does, cut and keep diving.";
  return [
    [`Jump when the bus clock shows ${Math.floor(lastStop)} s`, "The \"Last stop in\" timer at the top of your screen. Times below count from your jump.", 0, { label: "Jump at bus clock", value: Math.floor(lastStop) }],
    ...(glideAll ? [
      ["Open your glider right after you jump", "Press jump again as soon as you leave the bus (the game shows \"Deploy\").", 0.01, { label: "Glider", word: "Open at once", note: "as you leave the bus" }],
      ["Glide straight at your spot, all the way", `Your spot is at the edge of reach, so don't close the glider early.${ridgeNote}`, 0.02, { label: "Then", word: "Glide all the way", note: "to your spot" }],
    ] as Row[] : d.earlyPull ? [
      ["Open your glider right after you jump", "Press jump again as soon as you leave the bus. Gliding covers ground as fast as a dive.", 0.01, { label: "Glider", word: "Open at once", note: "as you leave the bus" }],
      [`Dive ${sec(d.diveAt)} s after you jump${landmark ? `, over ${landmark}` : ""}`, `Close the glider and dive at your spot. If unsure, glide a little longer.${ridgeNote}`, d.diveAt, { label: "Dive", value: d.diveAt }],
    ] as Row[] : pulled ? [
      ["Dive at your spot, flat and fast", `Hold forward and look only a little down.${ridgeNote}`, 0.01],
      [`Pull your glider ${sec(d.pullAt)} s after you jump`, `${landmark ? `About when you're over ${landmark}. ` : ""}Don't wait for it to open by itself.`, d.pullAt, { label: "Pull glider", value: d.pullAt }],
    ] as Row[] : [
      ["Dive straight at your spot", `The glider opens by itself ${sec(d.gliderAt)} s after you jump.${long ? " Stay on it." : ""}${ridgeNote}`, 0.01, { label: "Glider opens", value: d.gliderAt }],
    ] as Row[]),
    [`Cut ${sec(d.cutAt)} s after you jump`, long || glideAll ? "Press jump (\"Enter free fall\") when you're over your spot, even if you're still high." : "Press jump as soon as the game shows \"Enter free fall\", then fall.", d.cutAt, { label: "Cut glider", value: d.cutAt }],
    [`Land ${sec(d.time)} s after you jump`, `The glider reopens by itself just above ${place}.`, d.time, { label: "Land", value: d.time }],
  ].map(([title, text, at, bar]) => ({ title, text, at, bar }) as Step);
}
