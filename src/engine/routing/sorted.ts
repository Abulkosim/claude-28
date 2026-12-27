import { routeLength } from "../layout";
import type { Layout, SortRule, Stop } from "../types";

/**
 * The picks in the order of one fixed sort key, which is all
 * a warehouse system does when it "sorts by location". Unlike the S-shape rule it
 * doesn't look at the trip: the same two places always come in the same order.
 *
 *   aisle-bay   aisle by aisle, front to back in each.
 *   serpentine  aisle by aisle from the door's side of the floor (the left when the
 *               door is in the middle), front to back in the first, third, fifth ...
 *               aisle of the floor and back to front in the others.
 *
 * With several blocks the keys stay the same and an aisle runs through all of them,
 * the way bays are numbered: a list sorted by location is not split at a middle
 * cross aisle. The walk between two picks still uses one where that is shorter.
 */
export function sortedOrder(layout: Layout, stops: Stop[], rule: SortRule): number[] {
  const snake = rule === "serpentine";
  const last = layout.aisles - 1;
  const fromRight = snake && layout.depotAisle > last / 2;
  const aisle = (s: Stop): number => (fromRight ? last - s.aisle : s.aisle);
  return stops
    .map((_, i) => i)
    .sort((p, q) => {
      const a = stops[p];
      const b = stops[q];
      const k = aisle(a);
      return k - aisle(b) || (snake && k % 2 !== 0 ? b.y - a.y : a.y - b.y);
    });
}

/** Metres when the picks are walked in that order. */
export function sortedLength(layout: Layout, stops: Stop[], rule: SortRule): number {
  return routeLength(layout, stops, sortedOrder(layout, stops, rule));
}
