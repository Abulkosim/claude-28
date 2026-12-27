import type { ColumnMapping, FloorBuild, FloorParams, Issue, LocationPattern, Pick, Table, Tour, TourOptions } from "../types";
import { buildFloor } from "./floor";
import { buildPicks } from "./picks";
import { buildTours } from "./tours";

export { ReadError, type ReadErrorCode } from "./errors";
export { readTable } from "./table";
export { guessColumns } from "./columns";
export { guessLocationPattern, splitLocation } from "./location";
export { buildPicks, locationValues } from "./picks";
export { buildFloor } from "./floor";
export { buildTours } from "./tours";

/**
 * The whole chain after the person confirmed the reading. `picks` holds only
 * those with a known stop, and tours index into that filtered array.
 */
export function prepare(
  table: Table,
  mapping: ColumnMapping,
  pattern: LocationPattern,
  floor: FloorParams,
  tours?: TourOptions,
): { picks: Pick[]; tours: Tour[]; floor: FloorBuild; issues: Issue[]; timeFormat: string | null } {
  const built = buildPicks(table, mapping);
  const plan = buildFloor(built.picks, pattern, floor);
  const picks = built.picks.filter((p) => Object.hasOwn(plan.stops, p.loc));
  const issues = built.issues;
  if (picks.length < built.picks.length) {
    const first = built.picks.find((p) => !Object.hasOwn(plan.stops, p.loc))!;
    issues.push({ kind: "bad-location", row: first.row, count: built.picks.length - picks.length, example: first.loc });
  }
  return { picks, tours: buildTours(picks, tours), floor: plan, issues, timeFormat: built.timeFormat };
}
