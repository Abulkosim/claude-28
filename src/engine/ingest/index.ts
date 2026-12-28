import type { ColumnMapping, Doubt, FloorBuild, FloorParams, Issue, LocationPattern, Pick, Table, Tour, TourOptions, TripSummary } from "../types";
import { readingDoubts } from "./doubts";
import { planFloor } from "./floor";
import { buildPicks } from "./picks";
import { cutTrips } from "./tours";

export { ReadError, type ReadErrorCode } from "./errors";
export { readTable } from "./table";
export { guessColumns } from "./columns";
export { guessLocationPattern, rowFit, splitLocation } from "./location";
export { buildPicks, locationValues } from "./picks";
export { rowKinds } from "./rows";
export { buildFloor } from "./floor";
export { buildTours, cutTrips } from "./tours";
export { readingDoubts, resultDoubts } from "./doubts";

/**
 * The whole chain after the person confirmed the reading. `picks` holds only
 * those with a known stop, and tours index into that filtered array. Each
 * shelf has one spelling in `picks` and `floor.stops`: the one used most.
 * `trips` says how the trips were cut: the first thing to check.
 * `noClock` is for AuditInput: the times are only the order of the rows.
 */
export function prepare(
  table: Table,
  mapping: ColumnMapping,
  pattern: LocationPattern,
  floor: FloorParams,
  tours?: TourOptions,
): { picks: Pick[]; tours: Tour[]; floor: FloorBuild; issues: Issue[]; timeFormat: string | null; doubts: Doubt[]; noClock: boolean; trips: TripSummary } {
  const built = buildPicks(table, mapping);
  const { floor: plan, spelling, notes: floorNotes } = planFloor(built.picks, pattern, floor);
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
  const done = { ...plan, stops };
  const { tours: cut, summary, other, notes } = cutTrips(picks, { ...tours, clock }, done);
  return {
    picks,
    tours: cut,
    trips: summary,
    floor: done,
    issues,
    timeFormat: built.timeFormat,
    doubts: readingDoubts({ table, mapping, pattern, built, picks, floor: done, tours: cut, trips: summary, other, notes, floorNotes, params: floor }),
    noClock: !clock,
  };
}
