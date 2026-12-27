import { runLength, type Shift } from "../floor/shift";

/** The metres before each stop of trip `k` in the order they were scanned, then the way back to the door, and the red in each. */
export function legsOf(shift: Shift, k: number): { walked: number; wasted: number }[] {
  const { walked: runs, lines } = shift;
  const legs = Array.from({ length: shift.tourStops(k).length + 1 }, () => ({ walked: 0, wasted: 0 }));
  for (let i = runs.tour[k]; i < runs.tour[k + 1]; i++) {
    const leg = legs[runs.leg[i]];
    const length = runLength(lines, runs, i);
    leg.walked += length;
    leg.wasted += length * runs.waste[i];
  }
  return legs;
}
