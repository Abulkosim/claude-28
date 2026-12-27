import { depotStop, distance, routeLength } from "../layout";
import type { Layout, Route, Stop } from "../types";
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

/** Stop after this many tried moves. Only trips of several hundred stops get near it. */
const MAX_TRIES = 20_000_000;
/** Above this many places, distances are worked out on demand: a table would take too much memory. */
const MAX_TABLE = 1000;
/** Above this many places, nearest neighbour costs more time than it saves walking. */
const MAX_GREEDY = 3000;
const EPS = 1e-9;

/**
 * Best order found, not proven. Starts from the best of S-shape, nearest
 * neighbour and the recorded order, then applies 2-opt (turn a stretch around)
 * and or-opt (move one to three stops elsewhere) until neither helps.
 * No randomness: the same trip always gives the same route.
 *
 * `hint` is an order that was good for nearly the same stops. The search is then
 * also run from there, and the shorter result counts.
 */
export function localSearch(layout: Layout, stops: Stop[], distinct: Distinct = distinctStops(layout, stops), hint?: number[]): Route {
  const places = [depotStop(layout), ...distinct.nodes];
  const n = places.length;
  let d = (a: number, b: number): number => distance(layout, places[a], places[b]);
  if (n <= MAX_TABLE) {
    const table = new Float64Array(n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) table[i * n + j] = table[j * n + i] = d(i, j);
    d = (a, b) => table[a * n + b];
  }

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
  let start = recorded;
  let startLength = lengthOf(recorded);
  for (const t of n <= MAX_GREEDY ? [sShape, nearestNeighbour(n, d)] : [sShape]) {
    const l = lengthOf(t);
    if (l < startLength) {
      start = t;
      startLength = l;
    }
  }

  let t = Int32Array.from(start);
  improve(t, n, d);
  if (hint) {
    const other = Int32Array.from([0, ...nodesOf(distinct, hint).map((i) => i + 1), 0]);
    improve(other, n, d);
    if (lengthOf(other) < lengthOf(t)) t = other;
  }
  const order = expandOrder(distinct, Array.from(t.subarray(1, n), (i) => i - 1));
  return { order, length: routeLength(layout, stops, order), exact: false, method: "local-search" };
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

/** 2-opt and or-opt in place, until neither shortens the route. */
function improve(t: Int32Array, n: number, d: (a: number, b: number) => number): void {
  let tries = 0;
  let again = true;
  while (again && tries < MAX_TRIES) {
    again = false;
    // 2-opt: walk t[i..j] the other way round.
    for (let i = 1; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const gain = d(t[i - 1], t[i]) + d(t[j], t[j + 1]) - d(t[i - 1], t[j]) - d(t[i], t[j + 1]);
        if (gain > EPS) {
          reverse(t, i, j);
          again = true;
        }
      }
      tries += n - i;
    }
    // Or-opt: take t[i..e] out and put it between t[k] and t[k+1], either way round.
    for (let size = 1; size <= 3; size++) {
      for (let i = 1; i + size <= n; i++) {
        const e = i + size - 1;
        const a = t[i];
        const b = t[e];
        const freed = d(t[i - 1], a) + d(b, t[e + 1]) - d(t[i - 1], t[e + 1]);
        tries += n;
        if (freed <= EPS) continue;
        let best = EPS;
        let at = -1;
        let turned = false;
        for (let k = 0; k < n; k++) {
          if (k >= i - 1 && k <= e) continue;
          const open = freed + d(t[k], t[k + 1]);
          const same = open - d(t[k], a) - d(b, t[k + 1]);
          const flip = open - d(t[k], b) - d(a, t[k + 1]);
          if (same > best || flip > best) {
            turned = flip > same;
            best = turned ? flip : same;
            at = k;
          }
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
