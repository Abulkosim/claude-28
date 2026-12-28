import type { Doubt } from "../seam";

/** What a reader of the number has to know, the weightiest first. How the file was read stays on the check screen. */
const BEARS: Doubt["kind"][] = [
  "unused-cart", "two-readings", "trips-merged", "no-picker-column", "scanned-later", "too-far-for-the-clock", "shared-names", "several-floors",
  "zone-left-out", "many-left-out", "deep-floor", "one-pick-trips", "no-dates",
];
const weight = (d: Doubt) => BEARS.indexOf(d.kind);

/** Only the finished count shows these, so the check screen never had them. */
const LATE = new Set<Doubt["kind"]>(["high-waste"]);

/** Beside a headline: everything the person was stopped for and counted anyway, what only the count could show, then others, up to two lines. That times to the minute blur the waste is always said, last. */
export function main(doubts: Doubt[], lostSaid: boolean): Doubt[] {
  const heard = doubts.filter((d) => !(lostSaid && d.kind === "many-left-out"));
  const first = [...heard.filter((d) => d.level === "stop"), ...heard.filter((d) => d.level !== "stop" && LATE.has(d.kind))];
  const others = heard.filter((d) => !first.includes(d) && weight(d) >= 0).sort((a, b) => weight(a) - weight(b));
  const minutes = heard.filter((d) => d.kind === "minute-times" && !first.includes(d));
  return [...first, ...others.slice(0, Math.max(0, 2 - first.length)), ...minutes];
}

/** On the check screen: all of them, but for what the bar at its foot says already. */
export const toCheck = (doubts: Doubt[], problem: boolean, picks: number) => doubts.filter((d) => !(problem && (d.kind === "nothing-placed" || (d.kind === "rows-filtered" && !picks))));
