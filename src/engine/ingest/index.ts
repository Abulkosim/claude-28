import type { ColumnMapping, Doubt, FloorBuild, FloorParams, Issue, LocationPattern, Pick, Table, Tour, TourOptions } from "../types";
import { readingDoubts } from "./doubts";
import { planFloor } from "./floor";
import { buildPicks } from "./picks";
import { buildTours } from "./tours";

export { ReadError, type ReadErrorCode } from "./errors";
export { readTable } from "./table";
export { guessColumns } from "./columns";
export { guessLocationPattern, splitLocation } from "./location";
export { buildPicks, locationValues } from "./picks";
export { buildFloor } from "./floor";
export { buildTours } from "./tours";
export { readingDoubts, resultDoubts } from "./doubts";

/**
 * The whole chain after the person confirmed the reading. `picks` holds only
 * those with a known stop, and tours index into that filtered array. Each
 * shelf has one spelling in `picks` and `floor.stops`: the one used most.
 * `noClock` is for AuditInput: the times are only the order of the rows.
 */
export function prepare(
  table: Table,
  mapping: ColumnMapping,
  pattern: LocationPattern,
  floor: FloorParams,
  tours?: TourOptions,
): { picks: Pick[]; tours: Tour[]; floor: FloorBuild; issues: Issue[]; timeFormat: string | null; doubts: Doubt[]; noClock: boolean } {
  const built = buildPicks(table, mapping);
  const { floor: plan, spelling } = planFloor(built.picks, pattern, floor);
  const picks: Pick[] = [];
  const issues = built.issues;
  let lost = 0;
  let first: Pick | null = null;
  for (const p of built.picks) {
    const loc = spelling.get(p.loc);
    if (loc === undefined) {
      lost++;
      first ??= p;
    } else picks.push(loc === p.loc ? p : { ...p, loc });
  }
  if (first) issues.push({ kind: "bad-location", row: first.row, count: lost, example: first.loc });
  const stops: FloorBuild["stops"] = {};
  for (const loc of new Set(spelling.values())) stops[loc] = plan.stops[loc];
  const clock = built.clock !== false;
  const trips = buildTours(picks, { gapMin: 5, ...tours, clock });
  const done = { ...plan, stops };
  return {
    picks,
    tours: trips,
    floor: done,
    issues,
    timeFormat: built.timeFormat,
    doubts: readingDoubts({ table, mapping, pattern, picks, floor: done, tours: trips }),
    noClock: !clock,
  };
}
