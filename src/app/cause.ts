import type { FloorBuild, Issue } from "../engine/types";
import type { Doubt, Preview } from "./seam";

export type Cause = "returns" | "bad-time" | "empty-location" | "bad-location" | "filtered" | "other";

/** The part of the check screen where each is put right. */
const AT: Record<Cause, string> = { returns: "col-qty", "bad-time": "col-time", "empty-location": "col-loc", "bad-location": "codes", filtered: "rows", other: "col-loc" };

const returned = (doubts: Doubt[]) => doubts.find((d) => d.kind === "returns")?.n ?? 0;

/** Not one row can be counted: what took most of them, and where to change it. */
export function whyNone({ issues, doubts, unknown }: { issues: Issue[]; doubts: Doubt[]; unknown: number }): { cause: Cause; at: string } {
  const count = (kind: Issue["kind"]) => issues.find((i) => i.kind === kind)?.count ?? 0;
  const sizes: [Cause, number][] = [
    ["returns", returned(doubts)],
    ["bad-time", count("bad-time")],
    ["empty-location", count("empty-location")],
    ["bad-location", Math.max(count("bad-location"), unknown)],
  ];
  const [cause, n] = sizes.reduce((a, b) => (b[1] > a[1] ? b : a));
  // Rows left out on purpose are the reason only when nothing went wrong with the others.
  const real: Cause = n > 0 ? cause : doubts.some((d) => d.kind === "rows-filtered") ? "filtered" : "other";
  return { cause: real, at: AT[real] };
}

/** Rows left out that are on nobody's list of issues. */
export function leftOut({ issues, doubts, lost }: { issues: Issue[]; doubts: Doubt[]; lost: number }) {
  // A quantity we couldn't read still counts as one pick.
  const said = issues.reduce((n, i) => (i.kind === "bad-quantity" ? n : n + i.count), 0);
  const of = (kind: Doubt["kind"]) => doubts.find((d) => d.kind === kind)?.n ?? 0;
  const [returns, stray, filtered, copies] = [of("returns"), of("stray-dates"), of("rows-filtered"), of("repeated-rows")];
  return { returns, stray, filtered, copies, other: Math.max(0, lost - said - returns - stray - filtered - copies) };
}

/** Rows that nobody left out on purpose. */
export const unread = (c: { issues: Issue[]; doubts: Doubt[]; lost: number }) => {
  const { returns, stray, filtered, copies } = leftOut(c);
  return Math.max(0, c.lost - returns - stray - filtered - copies);
};

/** Share of the rows with a location that have a place on the floor. A handful of odd codes can sit on most of the rows. */
export function fitOfRows(p: { picks: number; issues: Issue[]; floor: Pick<FloorBuild, "unknown"> & { stops: Record<string, unknown> } } | Preview) {
  const misfit = p.issues.find((i) => i.kind === "bad-location")?.count ?? 0;
  if (p.picks + misfit === 0) return null;
  const codes = Object.keys(p.floor.stops).length;
  return { share: p.picks / (p.picks + misfit), codes, all: codes + p.floor.unknown.length };
}
