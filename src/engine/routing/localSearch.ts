import { depotStop, distance, routeLength } from "../layout";
import type { Layout, Route, Stop } from "../types";
import { sortedOrder } from "./sorted";
import { routeSShape } from "./sShape";

export interface Distinct {
  /** Stops with different places, none of them at the depot. */
  nodes: Stop[];
  /** For each input stop: its index in `nodes`, or -1 when it is at the depot. */
  nodeOf: number[];
}

/** Two picks at one place cost one walk, and a pick at the depot costs none. Merge both. */
export function distinctStops(layout: Layout, stops: Stop[]): Distinct {
  const depot = depotStop(layout);
  const nodes: Stop[] = [];
  const nodeOf: number[] = [];
  // By aisle, then by y. A whole shift in one trip has 200,000 picks, so no searching through a list.
  const known = new Map<number, Map<number, number>>();
  for (const s of stops) {
    if (s.aisle === depot.aisle && s.y === depot.y) {
      nodeOf.push(-1);
      continue;
    }
    let aisle = known.get(s.aisle);
    if (!aisle) known.set(s.aisle, (aisle = new Map()));
    let at = aisle.get(s.y);
    if (at === undefined) {
      at = nodes.push(s) - 1;
      aisle.set(s.y, at);
    }
    nodeOf.push(at);
  }
  return { nodes, nodeOf };
}

/** The nodes in the order that a route over all the stops first reaches them. */
function nodesOf(d: Distinct, order: number[]): number[] {
  const seen = new Uint8Array(d.nodes.length);
  const out: number[] = [];
  for (const i of order) {
    const node = d.nodeOf[i];
    if (node < 0 || seen[node]) continue;
    seen[node] = 1;
    out.push(node);
  }
  return out;
}

/** Undo the merge: an order over `nodes` becomes an order over all the input stops. */
export function expandOrder(d: Distinct, nodeOrder: ArrayLike<number>): number[] {
  const members: number[][] = d.nodes.map(() => []);
  const order: number[] = [];
  for (let i = 0; i < d.nodeOf.length; i++) {
    if (d.nodeOf[i] < 0) order.push(i);
    else members[d.nodeOf[i]].push(i);
  }
  for (let i = 0; i < nodeOrder.length; i++) order.push(...members[nodeOrder[i]]);
  return order;
}

/** Stop after this many tried moves. A trip that is searched whole does not get near it. */
const MAX_TRIES = 20_000_000;
/**
 * A trip with more places than this is improved in pieces. The work for one
 * search grows with more than the square of its size, so on whole shifts recorded
 * as one trip it would take minutes. In pieces it grows with the trip.
 */
const MAX_WHOLE = 500;
const PIECE = 300;
/** Above this many places, nearest neighbour costs more time than it saves walking. */
const MAX_GREEDY = 3000;
const EPS = 1e-9;

/**
 * Best order found, not proven. Starts from the best of S-shape, nearest
 * neighbour and the recorded order, then applies 2-opt (turn a stretch around)
 * and or-opt (move one to three stops elsewhere) until neither helps. Long trips
 * also start from the fixed sorts, and no trip ends longer than one of those.
 * No randomness: the same trip always gives the same route.
 *
 * `hint` is an order that was good for nearly the same stops. The search is then
 * also run from there, and the shorter result counts.
 */
export function localSearch(layout: Layout, stops: Stop[], distinct: Distinct = distinctStops(layout, stops), hint?: number[]): Route {
  const places = [depotStop(layout), ...distinct.nodes];
  const n = places.length;
  const table = n <= MAX_WHOLE ? distances(layout, places) : null;
  const d = (a: number, b: number): number => (table ? table[a * n + b] : distance(layout, places[a], places[b]));

  // A route is t[0..n], with the depot (0) at both ends.
  const lengthOf = (t: ArrayLike<number>): number => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += d(t[i], t[i + 1]);
    return sum;
  };
  const recorded = [0, ...distinct.nodes.map((_, i) => i + 1), 0];
  // Of all the stops, not of the distinct ones: a pick at the door changes which
  // side the S-shape starts from. Leaving out repeat visits never adds a step, so
  // the start is no longer than the S-shape the trip is compared with.
  const sShape = [0, ...nodesOf(distinct, routeSShape(layout, stops).order).map((i) => i + 1), 0];
  // By one fixed rule each. On a trip through nearly every aisle that is hard to beat.
  const bySort = (["aisle-bay", "serpentine"] as const).map((rule) => [0, ...sortedOrder(layout, distinct.nodes, rule).map((i) => i + 1), 0]);
  let start = recorded;
  let startLength = lengthOf(recorded);
  const starts = [sShape];
  if (n <= MAX_GREEDY) starts.push(nearestNeighbour(n, d));
  if (!table) starts.push(...bySort);
  for (const t of starts) {
    const l = lengthOf(t);
    if (l < startLength) {
      start = t;
      startLength = l;
    }
  }

  const shorten = (t: Int32Array): void => {
    if (table) improve(t, n, table, n);
    else improveInPieces(layout, places, t);
  };
  let t = Int32Array.from(start);
  shorten(t);
  if (hint) {
    const other = Int32Array.from([0, ...nodesOf(distinct, hint).map((i) => i + 1), 0]);
    shorten(other);
    if (lengthOf(other) < lengthOf(t)) t = other;
  }
  // The page shows what a fixed sort gives too, and the best order must not lose to it.
  for (const sorted of bySort) {
    if (lengthOf(sorted) >= lengthOf(t) - EPS) continue;
    t = Int32Array.from(sorted);
    shorten(t);
  }
  const order = expandOrder(distinct, Array.from(t.subarray(1, n), (i) => i - 1));
  return { order, length: routeLength(layout, stops, order), exact: false, method: "local-search" };
}

/** Every distance between the places: from a to b at a * places.length + b. */
function distances(layout: Layout, places: Stop[]): Float64Array {
  const n = places.length;
  const table = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) table[i * n + j] = table[j * n + i] = distance(layout, places[i], places[j]);
  return table;
}

/**
 * Improve stretches of the route one after the other, each between two places
 * that stay put. Every stretch starts in the middle of the one before, so that
 * no place is stuck at an edge. The route never gets longer.
 */
function improveInPieces(layout: Layout, places: Stop[], t: Int32Array): void {
  for (let from = 0; from < t.length - 2; from += PIECE / 2) {
    const piece = t.slice(from, from + PIECE);
    const order = Int32Array.from(piece, (_, i) => i);
    improve(order, piece.length - 1, distances(layout, Array.from(piece, (i) => places[i])), piece.length);
    order.forEach((i, k) => (t[from + k] = piece[i]));
  }
}

/** Always walk to the closest place not yet visited. */
function nearestNeighbour(n: number, d: (a: number, b: number) => number): number[] {
  const left = Array.from({ length: n - 1 }, (_, i) => i + 1);
  const t = [0];
  while (left.length > 0) {
    const here = t[t.length - 1];
    let best = 0;
    for (let k = 1; k < left.length; k++) if (d(here, left[k]) < d(here, left[best])) best = k;
    t.push(left[best]);
    left.splice(best, 1);
  }
  t.push(0);
  return t;
}

function reverse(t: Int32Array, i: number, j: number): void {
  for (; i < j; i++, j--) {
    const x = t[i];
    t[i] = t[j];
    t[j] = x;
  }
}

/**
 * 2-opt and or-opt in place, until neither shortens the route. t[0] and t[n] stay
 * where they are. `table` holds the distance from a to b at a * width + b. It is
 * read directly and not through a function, because this is where the time goes.
 */
function improve(t: Int32Array, n: number, table: Float64Array, width: number): void {
  let tries = 0;
  let again = true;
  while (again && tries < MAX_TRIES) {
    again = false;
    // 2-opt: walk t[i..j] the other way round.
    for (let i = 1; i < n - 1; i++) {
      const before = t[i - 1] * width;
      let first = t[i];
      let here = t[i + 1];
      for (let j = i + 1; j < n; j++) {
        const next = t[j + 1];
        const gain = table[before + first] + table[here * width + next] - table[before + here] - table[first * width + next];
        if (gain > EPS) {
          reverse(t, i, j);
          first = here;
          again = true;
        }
        here = next;
      }
      tries += n - i;
    }
    // Or-opt: take t[i..e] out and put it between t[k] and t[k+1], either way round.
    for (let size = 1; size <= 3; size++) {
      for (let i = 1; i + size <= n; i++) {
        const e = i + size - 1;
        const a = t[i] * width;
        const b = t[e] * width;
        const freed = table[a + t[i - 1]] + table[b + t[e + 1]] - table[t[i - 1] * width + t[e + 1]];
        tries += n;
        if (freed <= EPS) continue;
        let best = EPS;
        let at = -1;
        let turned = false;
        let here = t[0];
        for (let k = 0; k < n; k++) {
          const next = t[k + 1];
          if (k < i - 1 || k > e) {
            const open = freed + table[here * width + next];
            const same = open - table[a + here] - table[b + next];
            const flip = open - table[b + here] - table[a + next];
            if (same > best || flip > best) {
              turned = flip > same;
              best = turned ? flip : same;
              at = k;
            }
          }
          here = next;
        }
        if (at < 0) continue;
        again = true;
        // Two neighbouring stretches trade places in three reversals: each one,
        // then both together. Skipping the block's own leaves it turned.
        const from = Math.min(at + 1, i);
        const until = Math.max(at, e);
        if (at < i) reverse(t, from, i - 1);
        else reverse(t, e + 1, until);
        if (!turned) reverse(t, i, e);
        reverse(t, from, until);
      }
    }
  }
}
