import { routeLength } from "../layout";
import type { Layout, Route, Stop } from "../types";

/**
 * The rule most pickers are taught: sweep across the aisles that have a pick,
 * up one and down the next. The last aisle ends with the walk home.
 *
 * With one block, the sweep starts at whichever end of the picks is nearer the
 * depot (left on a tie).
 *
 * With several blocks: go to the farthest block that has picks and work back
 * towards the front, one block at a time (after Roodbergen and de Koster, 2001).
 * Each block is swept from whichever end is nearer to where the picker stands.
 * The farthest block is entered from its front, every other one from its back,
 * because that is where the block before leaves you. A pick exactly on a cross
 * aisle belongs to the block behind it.
 *
 * The length is the shortest walk through the picks in this order, so it can be
 * a little less than walking each aisle end to end.
 */
export function routeSShape(layout: Layout, stops: Stop[]): Route {
  const ys = layout.crossAisles;
  const blocks = Math.max(1, ys.length - 1);
  const byBlock: number[][] = Array.from({ length: blocks }, () => []);
  for (let i = 0; i < stops.length; i++) {
    let b = 0;
    while (b < blocks - 1 && stops[i].y >= ys[b + 1]) b++;
    byBlock[b].push(i);
  }

  const order: number[] = [];
  let here = layout.depotAisle;
  let up = true;
  for (let b = blocks - 1; b >= 0; b--) {
    const picks = byBlock[b];
    if (picks.length === 0) continue;
    picks.sort((p, q) => stops[p].aisle - stops[q].aisle || stops[p].y - stops[q].y || p - q);
    const left = stops[picks[0]].aisle;
    const right = stops[picks[picks.length - 1]].aisle;
    const fromRight = Math.abs(right - here) < Math.abs(left - here);

    const aisles: number[][] = [];
    for (const i of picks) {
      const last = aisles[aisles.length - 1];
      if (last && stops[last[0]].aisle === stops[i].aisle) last.push(i);
      else aisles.push([i]);
    }
    if (fromRight) aisles.reverse();
    for (const a of aisles) {
      order.push(...(up ? a : a.reverse()));
      up = !up;
    }
    here = fromRight ? left : right;
    up = false;
  }
  return { order, length: routeLength(layout, stops, order), exact: false, method: "s-shape" };
}
