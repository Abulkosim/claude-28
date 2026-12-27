import { routeLength } from "../layout";
import type { Layout, Route, Stop } from "../types";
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

/** The shortest route we can find, with `exact` saying whether it is proven. */
export function routeBest(layout: Layout, stops: Stop[]): Route {
  if (isSingleBlock(layout, stops)) return ratliffRosenthal(layout, stops);
  const distinct = distinctStops(layout, stops);
  if (distinct.nodes.length <= HELD_KARP_MAX) return heldKarp(layout, stops, distinct);
  // Never worse than the recorded or S-shape order: it starts from the better of them.
  return localSearch(layout, stops, distinct);
}

/** The same length as routeBest, without building the order when that saves time. */
export function bestLength(layout: Layout, stops: Stop[]): number {
  if (isSingleBlock(layout, stops)) return ratliffRosenthalLength(layout, stops);
  const distinct = distinctStops(layout, stops);
  if (distinct.nodes.length <= HELD_KARP_MAX) return heldKarpLength(layout, distinct.nodes);
  return localSearch(layout, stops, distinct).length;
}
