import { depotStop, distance, routeLength } from "../layout";
import type { Layout, Route, Stop } from "../types";
import { distinctStops, expandOrder } from "./localSearch";

/** Most distinct stops the exhaustive search takes on. Memory and time double with each one more. */
export const HELD_KARP_MAX = 12;

// Reused between calls: an audit makes tens of thousands of them.
const dist = new Float64Array(HELD_KARP_MAX * HELD_KARP_MAX);
const home = new Float64Array(HELD_KARP_MAX);
let cost = new Float64Array(0);

function bits(set: number): number {
  let count = 0;
  for (; set !== 0; set &= set - 1) count++;
  return count;
}

/** The best route, cut in two: depot, `head` ending at `from`, then `to` and the rest of `tail`, depot. */
interface Join {
  length: number;
  head: number;
  from: number;
  tail: number;
  to: number;
}

/**
 * M. Held and R. M. Karp, "A dynamic programming approach to sequencing
 * problems", J. SIAM 10(1), 1962. cost[set * n + j] is the shortest way to
 * leave the depot, visit every node in `set`, and stand at j.
 *
 * Distances are the same both ways, so the second half of a route is also a
 * path out of the depot, read backwards. Only sets of up to half the nodes are
 * solved, and the best route is the cheapest pair of halves.
 */
function solve(layout: Layout, nodes: Stop[]): Join {
  const n = nodes.length;
  if (n > HELD_KARP_MAX) throw new Error(`Held-Karp takes at most ${HELD_KARP_MAX} distinct stops, got ${n}`);
  if (n === 0) return { length: 0, head: 0, from: -1, tail: 0, to: -1 };
  const depot = depotStop(layout);
  for (let i = 0; i < n; i++) {
    home[i] = distance(layout, depot, nodes[i]);
    for (let j = 0; j < i; j++) dist[i * n + j] = dist[j * n + i] = distance(layout, nodes[i], nodes[j]);
  }
  if (n === 1) return { length: 2 * home[0], head: 1, from: 0, tail: 0, to: -1 };

  const sets = 1 << n;
  const half = Math.ceil(n / 2);
  if (cost.length < sets * n) cost = new Float64Array(sets * n);
  for (let set = 1; set < sets; set++) {
    if (bits(set) > half) continue;
    // Walk the set bits only: this loop is where a multi-block audit spends its time.
    for (let js = set; js !== 0; js &= js - 1) {
      const j = 31 - Math.clz32(js & -js);
      const before = set ^ (1 << j);
      cost[set * n + j] = before === 0 ? home[j] : cheapest(before, j, n);
    }
  }

  const best: Join = { length: Infinity, head: 0, from: -1, tail: 0, to: -1 };
  for (let head = 1; head < sets; head++) {
    if (bits(head) !== half) continue;
    const tail = sets - 1 - head;
    for (let ks = tail; ks !== 0; ks &= ks - 1) {
      const k = 31 - Math.clz32(ks & -ks);
      const c = cheapest(head, k, n) + cost[tail * n + k];
      if (c < best.length) {
        best.length = c;
        best.head = head;
        best.tail = tail;
        best.to = k;
      }
    }
  }
  best.from = cheapestAt(best.head, best.to, n);
  return best;
}

/** Leave the depot, visit `set`, then go to `to`. */
function cheapest(set: number, to: number, n: number): number {
  const from = set * n;
  const row = to * n;
  let best = Infinity;
  for (let ks = set; ks !== 0; ks &= ks - 1) {
    const k = 31 - Math.clz32(ks & -ks);
    const c = cost[from + k] + dist[row + k];
    if (c < best) best = c;
  }
  return best;
}

/** The last node of `set` on that way. */
function cheapestAt(set: number, to: number, n: number): number {
  let at = -1;
  for (let k = 0; k < n; k++) {
    if (set & (1 << k) && (at < 0 || cost[set * n + k] + dist[to * n + k] < cost[set * n + at] + dist[to * n + at])) at = k;
  }
  return at;
}

/** The nodes of `set` in the order that ends at `last`, last one first. */
function trace(set: number, last: number, n: number): number[] {
  const out: number[] = [];
  while (set !== 0) {
    out.push(last);
    set ^= 1 << last;
    if (set !== 0) last = cheapestAt(set, last, n);
  }
  return out;
}

/** Shortest length only. `nodes` must already be distinct. */
export function heldKarpLength(layout: Layout, nodes: Stop[]): number {
  return solve(layout, nodes).length;
}

/** Exact shortest route, for up to HELD_KARP_MAX distinct stops. */
export function heldKarp(layout: Layout, stops: Stop[], distinct = distinctStops(layout, stops)): Route {
  const n = distinct.nodes.length;
  const { head, from, tail, to } = solve(layout, distinct.nodes);
  const order = expandOrder(distinct, [...trace(head, from, n).reverse(), ...trace(tail, to, n)]);
  return { order, length: routeLength(layout, stops, order), exact: true, method: "held-karp" };
}
