import type { Projection } from "./project";
import type { Shift } from "./shift";

/** One rack face beside a stop, device pixels, and how busy it is, 0..1. */
export interface RackCell {
  x: number;
  y: number;
  w: number;
  h: number;
  heat: number;
}

/** Edges of the two rack halves that flank aisle a, across the aisles: [from, to] on the low side, then on the high side. */
export function flanks(p: Projection, a: number): [[number, number], [number, number]] {
  const last = p.layout.aisles - 1;
  const left = p.aisleEdge(a);
  const right = left + p.aisle;
  const lowGap = a === 0 ? null : rackSplit(p, p.aisleEdge(a - 1) + p.aisle, left);
  const highGap = a === last ? null : rackSplit(p, right, p.aisleEdge(a + 1));
  return [
    [lowGap ? lowGap[1] : p.u0, left],
    [right, highGap ? highGap[0] : p.u1],
  ];
}

/** Racks between two aisles stand back to back, with a hair of floor between them where there is room for it. */
export function rackSplit(p: Projection, from: number, to: number): [number, number] {
  const seam = to - from >= 10 * p.dpr ? Math.max(1, Math.round(p.dpr / 2)) : 0;
  const mid = Math.floor((from + to - seam) / 2);
  return [mid, mid + seam];
}

/** Length of one bay: the smallest gap between neighbouring stops that is common on this floor. */
export function bayLength(ys: number[]): number {
  const sorted = [...new Set(ys)].sort((a, b) => a - b);
  const count = new Map<number, number>();
  for (let i = 1; i < sorted.length; i++) {
    const cm = Math.round((sorted[i] - sorted[i - 1]) * 100);
    if (cm > 0) count.set(cm, (count.get(cm) ?? 0) + 1);
  }
  const common = [...count].filter(([, n]) => n >= (sorted.length - 1) * 0.1).map(([cm]) => cm);
  return common.length ? Math.min(...common) / 100 : 1.2;
}

/**
 * The racks beside every stop that was picked from. A log doesn't say which
 * side of the aisle a pick was on, so both sides get the visits.
 *
 * Heat is the square root of the visits, against the 98th percentile: a stop
 * needs four times the picks to look twice as busy, and one runaway stop
 * doesn't wash out the rest.
 */
export function rackCells(shift: Shift, p: Projection): RackCell[] {
  const { visits } = shift;
  if (!visits.length) return [];
  const { layout } = p;
  const bay = bayLength(visits.map((v) => v.y));
  const counts = visits.map((v) => v.picks).sort((a, b) => a - b);
  const full = counts[Math.floor((counts.length - 1) * 0.98)];
  const out: RackCell[] = [];
  for (const { aisle, y, picks } of visits) {
    // Cells end where the rack ends, at the cross aisles either side of the stop.
    let c = 0;
    while (c + 2 < layout.crossAisles.length && layout.crossAisles[c + 1] <= y) c++;
    const [lo, hi] = p.turned
      ? [p.crossEdge(c) + p.cross, p.crossEdge(c + 1)]
      : [p.crossEdge(c + 1) + p.cross, p.crossEdge(c)];
    const u = aisle * layout.aislePitch;
    const at = (v: number) => Math.round(p.turned ? p.x(u, v) : p.y(u, v));
    const a = Math.max(lo, Math.min(at(y - bay / 2), at(y + bay / 2)));
    const b = Math.min(hi, Math.max(at(y - bay / 2), at(y + bay / 2)));
    if (b <= a) continue;
    const heat = Math.min(1, Math.sqrt(picks / full));
    for (const [from, to] of flanks(p, aisle)) {
      if (to <= from) continue;
      out.push(p.turned ? { x: a, y: from, w: b - a, h: to - from, heat } : { x: from, y: a, w: to - from, h: b - a, heat });
    }
  }
  return out;
}
