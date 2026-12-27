import { expect, it } from "vitest";
import { DEFAULT_PARAMS } from "../engine/types";
import { buildShift } from "../floor";
import * as reader from "./reader";
import { legsOf } from "./trip";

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
  }
});
