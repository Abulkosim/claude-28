import type { Doubt } from "../seam";

/** What a reader of the number has to know. How the file was read stays on the check screen. */
const BEARS = new Set<Doubt["kind"]>(["two-readings", "no-picker-column", "scanned-later", "too-far-for-the-clock", "several-floors", "zone-left-out", "high-waste", "many-left-out", "deep-floor", "one-pick-trips"]);

/** Beside a headline: everything the person was stopped for and counted anyway, then others, up to two lines. */
export function main(doubts: Doubt[], lostSaid: boolean): Doubt[] {
  const said = doubts.filter((d) => !(lostSaid && d.kind === "many-left-out"));
  const stops = said.filter((d) => d.level === "stop");
  return [...stops, ...said.filter((d) => d.level !== "stop" && BEARS.has(d.kind)).slice(0, Math.max(0, 2 - stops.length))];
}
