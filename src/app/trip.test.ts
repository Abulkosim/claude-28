import { expect, it } from "vitest";
import { DEFAULT_PARAMS } from "../engine/types";
import { buildShift } from "../floor";
import * as reader from "./reader";
import { legsOf, tripRows, tripTotals } from "./trip";

it("splits a trip into the metres before each stop, and what was wasted of them", async () => {
  const s = { id: "sample", file: null };
  const o = await reader.open(s, () => {});
  const { input, result } = await reader.count(s, o.settings, DEFAULT_PARAMS, () => {});
  const shift = buildShift(input, result);
  for (const k of [0, 7, 100, 480]) {
    const legs = legsOf(shift, k);
    const r = result.tours[k];
    // One for each stop, and the way back to the door.
    expect(legs).toHaveLength(input.tours[k].picks.length + 1);
    expect(legs.reduce((n, l) => n + l.walked, 0)).toBeCloseTo(r.walked, 3);
    expect(legs.reduce((n, l) => n + l.wasted, 0)).toBeCloseTo(r.walked - r.best, 3);
    const best = legsOf(shift, k, "best");
    expect(best).toHaveLength(legs.length);
    expect(best.reduce((n, l) => n + l.walked, 0)).toBeCloseTo(r.best, 3);
  }
});

it("lists a trip as walked and in the best order, and each column adds up to the counters", async () => {
  const s = { id: "sample", file: null };
  const o = await reader.open(s, () => {});
  const { input, result } = await reader.count(s, o.settings, DEFAULT_PARAMS, () => {});
  const shift = buildShift(input, result);
  const totals = tripTotals(result);
  expect(totals.reduce((n, x) => n + x.wasted, 0)).toBe(Math.round(result.metres.walked - result.metres.best));
  input.tours.forEach((tour, k) => {
    const total = totals[k];
    expect(Math.abs(total.best - result.tours[k].best)).toBeLessThan(2);
    const [was, best] = (["walked", "best"] as const).map((view) => tripRows(shift, k, view, total));
    const sum = (rows: typeof was, key: "metres" | "wasted") => rows.reduce((n, r) => n + r[key], 0);
    expect([sum(was, "metres"), sum(was, "wasted"), sum(best, "metres")]).toEqual([total.walked, total.wasted, total.best]);
    expect(was.map((r) => r.at)).toEqual([...tour.picks.keys(), null]);
    expect(best.map((r) => r.at)).toEqual([...result.tours[k].bestOrder, null]);
    expect(best.every((r) => r.wasted === 0)).toBe(true);
  });
});
