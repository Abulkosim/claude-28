import { runLength, type Shift } from "../floor/shift";
import type { AuditResult } from "../engine/types";
import { shown, split } from "./money";
import type { View } from "./store";

/** The metres before each stop of trip `k`, as scanned or in the best order, then the way back to the door, and the red in each. */
export function legsOf(shift: Shift, k: number, view: View = "walked"): { walked: number; wasted: number }[] {
  const { lines } = shift;
  const runs = shift[view];
  const legs = Array.from({ length: shift.tourStops(k).length + 1 }, () => ({ walked: 0, wasted: 0 }));
  for (let i = runs.tour[k]; i < runs.tour[k + 1]; i++) {
    const leg = legs[runs.leg[i]];
    const length = runLength(lines, runs, i);
    leg.walked += length;
    if (view === "walked") leg.wasted += length * runs.waste[i];
  }
  return legs;
}

type Shown = ReturnType<typeof shown>;
const known = new WeakMap<AuditResult["tours"], Shown[]>();

/** Every trip in whole metres, adding up to the whole log's. One list for the table, the counters and the exports. */
export function tripTotals({ tours, metres: m }: Pick<AuditResult, "tours" | "metres">): Shown[] {
  const hit = known.get(tours);
  if (hit) return hit;
  const walked = split(tours.map((r) => r.walked), m.walked, 1);
  const wasted = split(tours.map((r) => r.walked - r.best), m.walked - m.best, 1);
  const all = tours.map((_, k) => ({ walked: walked[k], wasted: wasted[k], best: walked[k] - wasted[k] }));
  known.set(tours, all);
  return all;
}

/** One trip as a list to read: which pick of the trip each row is (null: the door), in whole metres that add up to the trip's own. */
export function tripRows(shift: Shift, k: number, view: View, total: Shown): { at: number | null; metres: number; wasted: number }[] {
  const legs = legsOf(shift, k, view);
  const metres = split(legs.map((l) => l.walked), view === "best" ? total.best : total.walked, 1);
  const wasted = view === "walked" ? split(legs.map((l) => l.wasted), total.wasted, 1) : legs.map(() => 0);
  const order = view === "best" ? shift.bestOrder(k) : legs.slice(1).map((_, i) => i);
  return legs.map((_, i) => ({ at: order[i] ?? null, metres: metres[i], wasted: wasted[i] }));
}
