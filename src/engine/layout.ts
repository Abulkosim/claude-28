import type { Layout, Pt, Stop } from "./types";

/** Where a stop is on the floor, metres. */
export function stopPt(layout: Layout, s: Stop): Pt {
  return { x: s.aisle * layout.aislePitch, y: s.y };
}

/** The depot as a stop: its aisle, on the front cross aisle. */
export function depotStop(layout: Layout): Stop {
  return { aisle: layout.depotAisle, y: layout.crossAisles[0] };
}

/** Index of the cross aisle that gives the shortest walk between two stops in different aisles. */
export function bestCross(layout: Layout, a: Stop, b: Stop): number {
  const ys = layout.crossAisles;
  let best = 0;
  let bestD = Infinity;
  for (let c = 0; c < ys.length; c++) {
    const d = Math.abs(a.y - ys[c]) + Math.abs(b.y - ys[c]);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/** Shortest walking distance between two stops, metres. */
export function distance(layout: Layout, a: Stop, b: Stop): number {
  if (a.aisle === b.aisle) return Math.abs(a.y - b.y);
  const yc = layout.crossAisles[bestCross(layout, a, b)];
  return Math.abs(a.y - yc) + Math.abs(a.aisle - b.aisle) * layout.aislePitch + Math.abs(b.y - yc);
}

/** The shortest walk between two stops as a polyline, both ends included. */
export function walk(layout: Layout, a: Stop, b: Stop): Pt[] {
  const pa = stopPt(layout, a);
  const pb = stopPt(layout, b);
  if (a.aisle === b.aisle) return a.y === b.y ? [pa] : [pa, pb];
  const yc = layout.crossAisles[bestCross(layout, a, b)];
  const out: Pt[] = [pa];
  if (pa.y !== yc) out.push({ x: pa.x, y: yc });
  out.push({ x: pb.x, y: yc });
  if (pb.y !== yc) out.push(pb);
  return out;
}

/** Depot, the stops in the given order, depot. Metres. */
export function routeLength(layout: Layout, stops: Stop[], order?: number[]): number {
  const n = order ? order.length : stops.length;
  if (n === 0) return 0;
  const depot = depotStop(layout);
  let prev = depot;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const s = stops[order ? order[i] : i];
    total += distance(layout, prev, s);
    prev = s;
  }
  return total + distance(layout, prev, depot);
}

/**
 * The whole route as one polyline: depot, each stop in order, depot.
 * `marks[i]` is the index in the polyline where stop order[i] is reached.
 */
export function routePath(
  layout: Layout,
  stops: Stop[],
  order?: number[],
): { pts: Pt[]; marks: number[] } {
  const n = order ? order.length : stops.length;
  const depot = depotStop(layout);
  const pts: Pt[] = [stopPt(layout, depot)];
  const marks: number[] = [];
  let prev = depot;
  for (let i = 0; i <= n; i++) {
    const s = i < n ? stops[order ? order[i] : i] : depot;
    const leg = walk(layout, prev, s);
    for (let k = 1; k < leg.length; k++) pts.push(leg[k]);
    if (i < n) marks.push(pts.length - 1);
    prev = s;
  }
  return { pts, marks };
}

/** Width and depth of the floor, metres. */
export function floorSize(layout: Layout): { w: number; h: number } {
  const ys = layout.crossAisles;
  return { w: (layout.aisles - 1) * layout.aislePitch, h: ys[ys.length - 1] - ys[0] };
}
