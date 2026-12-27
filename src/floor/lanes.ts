import type { Shift } from "./shift";

/** A stable number in 0..1 for a trip. */
function hash(k: number, salt: number): number {
  let h = Math.imul(k + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/**
 * Where a picker is on the floor, metres. Each trip keeps a little to one side
 * of the walkway, always the same, so people who pass each other stay apart.
 */
export function pickerPoint(
  shift: Shift,
  view: "walked" | "best",
  trip: number,
  i: number,
  part: number,
): { u: number; v: number } {
  const { layout, lines } = shift;
  const runs = shift[view];
  const offU = (hash(trip, 1) - 0.5) * 0.6 * layout.aisleWidth;
  const offV = (hash(trip, 2) - 0.5) * 0.6 * layout.crossAisleWidth;
  const l = runs.line[i];
  const aisle = l < lines.aisles;
  const turn = (j: number) => {
    if (j < runs.tour[trip] || j >= runs.tour[trip + 1] || runs.line[j] < lines.aisles === aisle) return 0;
    return aisle ? offV : offU;
  };
  const a = lines.pos[runs.from[i]] + turn(i - 1);
  const b = lines.pos[runs.to[i]] + turn(i + 1);
  const along = a + (b - a) * part;
  return aisle
    ? { u: l * layout.aislePitch + offU, v: along }
    : { u: along, v: layout.crossAisles[l - lines.aisles] + offV };
}
