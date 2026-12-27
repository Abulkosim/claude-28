import { routeLength } from "../layout";
import type { Layout, Route, Stop } from "../types";
import { canSweep, sweepLength } from "./blocks";
import { heldKarp, HELD_KARP_MAX, heldKarpLength } from "./heldKarp";
import { distinctStops, localSearch } from "./localSearch";
import { ratliffRosenthal, ratliffRosenthalLength } from "./ratliffRosenthal";
import { routeSShape } from "./sShape";

export { routeSShape };

/** The picks in the order they were scanned. */
export function routeRecorded(layout: Layout, stops: Stop[]): Route {
  return {
    order: stops.map((_, i) => i),
    length: routeLength(layout, stops),
    exact: false,
    method: "recorded",
  };
}

/** Slack for rounding when a stop sits on a cross aisle. */
const EPS = 1e-9;

/** One block, and every stop between its two cross aisles: what the 1983 proof covers. */
function isSingleBlock(layout: Layout, stops: Stop[]): boolean {
  const ys = layout.crossAisles;
  if (ys.length !== 2) return false;
  for (const s of stops) if (s.y < ys[0] - EPS || s.y > ys[1] + EPS) return false;
  return true;
}

/** Whether the sweep over the blocks beats the exhaustive search for this many places. Each block added makes it slower. */
function sweepIsFaster(layout: Layout, places: number, stops: Stop[]): boolean {
  const cross = layout.crossAisles.length;
  return cross <= 4 && places >= (cross === 3 ? 8 : 10) && canSweep(layout, stops);
}

/** The shortest route we can find, with `exact` saying whether it is proven. */
export function routeBest(layout: Layout, stops: Stop[]): Route {
  if (isSingleBlock(layout, stops)) return ratliffRosenthal(layout, stops);
  const distinct = distinctStops(layout, stops);
  if (distinct.nodes.length <= HELD_KARP_MAX) {
    // The sweep proves the length but gives no order. A local search nearly always
    // finds an order of that length, in a fraction of the time an exhaustive one takes.
    if (sweepIsFaster(layout, distinct.nodes.length, distinct.nodes)) {
      const found = localSearch(layout, stops, distinct);
      if (found.length <= sweepLength(layout, distinct.nodes) + EPS) return { ...found, exact: true, method: "held-karp" };
    }
    return heldKarp(layout, stops, distinct);
  }
  // Never longer than the recorded or S-shape order: it starts from the better of
  // them and only ever shortens it.
  return localSearch(layout, stops, distinct);
}

/** A length for comparing, and the order behind it only where luck plays a part. */
export interface Measured {
  length: number;
  /** Null when the length is proven shortest. */
  order: number[] | null;
}

/**
 * The shortest length, proven wherever a proof is quick. For long trips on two to
 * four blocks that is a little less than routeBest, which needs an order to show
 * and takes the best it finds. For `hint` see localSearch.
 */
export function measureBest(layout: Layout, stops: Stop[], hint?: number[]): Measured {
  if (isSingleBlock(layout, stops)) return { length: ratliffRosenthalLength(layout, stops), order: null };
  const distinct = distinctStops(layout, stops);
  const n = distinct.nodes.length;
  if (n > HELD_KARP_MAX ? canSweep(layout, distinct.nodes) : sweepIsFaster(layout, n, distinct.nodes)) {
    return { length: sweepLength(layout, distinct.nodes), order: null };
  }
  if (n <= HELD_KARP_MAX) return { length: heldKarpLength(layout, distinct.nodes), order: null };
  const { length, order } = localSearch(layout, stops, distinct, hint);
  return { length, order };
}
