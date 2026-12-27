import { routeLength } from "../layout";
import type { Layout, Route, Stop } from "../types";

/*
 * H. D. Ratliff and A. S. Rosenthal, "Order-picking in a rectangular
 * warehouse: a solvable case of the traveling salesman problem", Operations
 * Research 31(3), 1983.
 *
 * Sweep the aisles left to right and build the cheapest set of walked edges.
 * All that matters about the part already built is how it meets the current
 * aisle's two ends: whether each end has an odd, even or zero number of edges,
 * and whether the part is in one piece or two.
 *
 *   UU   both ends odd, one piece
 *   BACK only the back end touched (even)
 *   FRNT only the front end touched (even)
 *   ONE  both ends even, one piece
 *   TWO  both ends even, two pieces that a later aisle must join
 *
 * Aisles with nothing to visit are skipped. Walking through one is never
 * needed: slide that crossing sideways and the cost changes linearly, so it is
 * at least as cheap at one of the neighbouring aisles that have a stop. That
 * also means the sweep never meets the paper's "finished, nothing touched" state.
 *
 * The depot goes in as one more stop at the front end of its aisle. A stop on a
 * cross aisle needs no special case: reaching it from that end costs 0 but still
 * marks the end as touched, so the rest of the route has to connect to it.
 */
const UU = 0;
const BACK = 1;
const FRNT = 2;
const ONE = 3;
const TWO = 4;

// How an aisle is walked.
const THROUGH = 0; // once, end to end
const FROM_BACK = 1; // in from the back to the nearest-front stop, and out again
const FROM_FRONT = 2; // in from the front to the farthest stop, and out again
const GAP = 3; // in and out from both ends, leaving the largest gap unwalked
const TWICE = 4; // end to end and back

// Scratch, reused between calls: an audit makes hundreds of thousands of them.
let cap = 0;
/** Stops and depot sorted by aisle, then y. */
let itemAisle: Float64Array;
let itemY: Float64Array;
let itemId: Int32Array;
/** Per aisle with stops: number, first item, cost of each partial walk, and DP values. */
let aisleNo: Float64Array;
let aisleFrom: Int32Array;
let costBack: Float64Array;
let costFront: Float64Array;
let costGap: Float64Array;
let value: Float64Array;
/** Tour graph for reading off the order. */
let itemNode: Int32Array;
let nodeItem: Int32Array;
let head: Int32Array;
let next: Int32Array;
let to: Int32Array;
let used: Uint8Array;
let stack: Int32Array;
let circuit: Int32Array;

function reserve(items: number): void {
  if (items <= cap) return;
  cap = Math.max(64, items * 2);
  itemAisle = new Float64Array(cap);
  itemY = new Float64Array(cap);
  itemId = new Int32Array(cap);
  aisleNo = new Float64Array(cap);
  aisleFrom = new Int32Array(cap + 1);
  costBack = new Float64Array(cap);
  costFront = new Float64Array(cap);
  costGap = new Float64Array(cap);
  value = new Float64Array(cap * 5);
  itemNode = new Int32Array(cap);
  // At most 3 nodes per item (itself and two aisle ends), 2 edges up from each
  // node and 4 across from each aisle.
  nodeItem = new Int32Array(cap * 3 + 1);
  head = new Int32Array(cap * 3);
  next = new Int32Array(cap * 20);
  to = new Int32Array(cap * 20);
  used = new Uint8Array(cap * 10);
  stack = new Int32Array(cap * 10 + 1);
  circuit = new Int32Array(cap * 10 + 1);
}

function load(layout: Layout, stops: Stop[]): void {
  const n = stops.length;
  const front = layout.crossAisles[0];
  const back = layout.crossAisles[1];
  // A bay's y and the cross aisle's y come from different sums and can differ in
  // the last bit. Snap them together, or the stop falls off the end of the aisle.
  const snap = (y: number): number => (y < front ? front : y > back ? back : y);
  reserve(n + 1);
  itemAisle[0] = layout.depotAisle;
  itemY[0] = front;
  itemId[0] = n;
  if (n <= 64) {
    for (let i = 0; i < n; i++) insert(0, i + 1, stops[i].aisle, snap(stops[i].y), i);
    return;
  }
  // Long trips: count the stops in each aisle, then sort inside the aisle.
  let lo = layout.depotAisle;
  let hi = lo;
  for (const { aisle } of stops) {
    if (aisle < lo) lo = aisle;
    if (aisle > hi) hi = aisle;
  }
  const from = new Int32Array(hi - lo + 2);
  for (const { aisle } of stops) from[aisle - lo + 1]++;
  from[layout.depotAisle - lo + 1]++;
  for (let a = 1; a < from.length; a++) from[a] += from[a - 1];
  const filled = from.slice();
  const depotAt = filled[layout.depotAisle - lo]++;
  itemAisle[depotAt] = layout.depotAisle;
  itemY[depotAt] = front;
  itemId[depotAt] = n;
  const crowded: number[][] = [];
  for (let i = 0; i < n; i++) {
    const a = stops[i].aisle - lo;
    if (from[a + 1] - from[a] > 64) (crowded[a] ??= []).push(i);
    else insert(from[a], filled[a]++, stops[i].aisle, snap(stops[i].y), i);
  }
  crowded.forEach((ids, a) => {
    ids.sort((p, q) => snap(stops[p].y) - snap(stops[q].y) || p - q);
    // The depot, if it is in this aisle, is already first: nothing lies in front of it.
    for (const i of ids) {
      const at = filled[a]++;
      itemAisle[at] = stops[i].aisle;
      itemY[at] = snap(stops[i].y);
      itemId[at] = i;
    }
  });
}

/** Insertion sort step: items first..end-1 are in order, put one more among them. */
function insert(first: number, end: number, aisle: number, y: number, id: number): void {
  let k = end - 1;
  while (k >= first && (itemAisle[k] > aisle || (itemAisle[k] === aisle && itemY[k] > y))) {
    itemAisle[k + 1] = itemAisle[k];
    itemY[k + 1] = itemY[k];
    itemId[k + 1] = itemId[k];
    k--;
  }
  itemAisle[k + 1] = aisle;
  itemY[k + 1] = y;
  itemId[k + 1] = id;
}

/** Run the sweep over the loaded items. Returns how many aisles have something in them. */
function sweep(layout: Layout, items: number): number {
  const front = layout.crossAisles[0];
  const back = layout.crossAisles[1];
  const through = back - front;
  const twice = 2 * through;
  let g = 0;
  for (let i = 0; i < items; g++) {
    const aisle = itemAisle[i];
    const first = i;
    let gap = 0;
    i++;
    while (i < items && itemAisle[i] === aisle) {
      const d = itemY[i] - itemY[i - 1];
      if (d > gap) gap = d;
      i++;
    }
    aisleNo[g] = aisle;
    aisleFrom[g] = first;
    const cb = (costBack[g] = 2 * (back - itemY[first]));
    const cf = (costFront[g] = 2 * (itemY[i - 1] - front));
    const cg = (costGap[g] = 2 * (through - gap));
    const v = g * 5;
    if (g === 0) {
      value[UU] = through;
      value[BACK] = cb;
      value[FRNT] = cf;
      value[ONE] = twice;
      value[TWO] = cg;
      continue;
    }
    // Two edges to the next aisle: one on each cross aisle, or both on one. Or four.
    const h = 2 * (aisle - aisleNo[g - 1]) * layout.aislePitch;
    const u = v - 5;
    const inUU = value[u + UU] + h;
    const inBack = Math.min(value[u + BACK], value[u + ONE]) + h;
    const inFrnt = Math.min(value[u + FRNT], value[u + ONE]) + h;
    const inOne = value[u + ONE] + 2 * h;
    const inTwo = value[u + TWO] + 2 * h;
    const partial = Math.min(cb, cf, cg);
    value[v + UU] = Math.min(inUU + partial, Math.min(inBack, inFrnt, inOne, inTwo) + through);
    value[v + BACK] = inBack + cb;
    value[v + FRNT] = inFrnt + cf;
    value[v + ONE] = Math.min(inUU + through, inOne + partial, Math.min(inBack, inFrnt, inTwo) + twice);
    value[v + TWO] = Math.min(inFrnt + cb, inBack + cf, Math.min(inBack, inFrnt) + cg, inTwo + partial);
  }
  aisleFrom[g] = items;
  return g;
}

function finish(aisles: number): number {
  const v = (aisles - 1) * 5;
  return Math.min(value[v + BACK], value[v + FRNT], value[v + ONE]);
}

/** Length of the shortest route, without the order. Single block only. */
export function ratliffRosenthalLength(layout: Layout, stops: Stop[]): number {
  if (stops.length === 0) return 0;
  load(layout, stops);
  return finish(sweep(layout, stops.length + 1));
}

/** The same floor with only its front and back cross aisles: a trip there routes in a microsecond. */
export function quickLayout(layout: Layout, stops: Stop[]): Layout {
  const ys = layout.crossAisles;
  let back = ys[ys.length - 1];
  for (const s of stops) if (s.y > back) back = s.y;
  return { ...layout, crossAisles: [ys[0], back] };
}

/** A trip and the depot, sorted for the sweep, to measure it many times against others with joinedLength(). */
export interface Swept {
  /** The aisles with something in them, left to right. */
  aisle: Float64Array;
  /** For each aisle its first stop in `y`, and the end of the list. */
  from: Int32Array;
  /** For each aisle the longest stretch between two neighbouring stops. */
  gap: Float64Array;
  y: Float64Array;
}

export function sweepOrder(layout: Layout, stops: Stop[]): Swept {
  load(layout, stops);
  const items = stops.length + 1;
  const aisles = sweep(layout, items);
  const gap = new Float64Array(aisles);
  for (let g = 0; g < aisles; g++) {
    for (let i = aisleFrom[g] + 1; i < aisleFrom[g + 1]; i++) gap[g] = Math.max(gap[g], itemY[i] - itemY[i - 1]);
  }
  return { aisle: aisleNo.slice(0, aisles), from: aisleFrom.slice(0, aisles + 1), gap, y: itemY.slice(0, items) };
}

/** The longest stretch between neighbours when the stops of one aisle in both trips are put together. */
function sharedGap(a: Swept, g: number, b: Swept, h: number): number {
  let i = a.from[g];
  let j = b.from[h];
  const n = a.from[g + 1];
  const m = b.from[h + 1];
  let y = Math.min(a.y[i], b.y[j]);
  let gap = 0;
  while (i < n || j < m) {
    const to = j === m || (i < n && a.y[i] <= b.y[j]) ? a.y[i++] : b.y[j++];
    if (to - y > gap) gap = to - y;
    y = to;
  }
  return gap;
}

/**
 * Length of the shortest route through the stops of both trips. Planning carts asks
 * this millions of times, so it is written out: the same sums as in sweep(), aisle
 * by aisle over two sorted lists, with nothing stored.
 */
export function joinedLength(layout: Layout, a: Swept, b: Swept): number {
  const front = layout.crossAisles[0];
  const back = layout.crossAisles[1];
  const pitch = layout.aislePitch;
  const through = back - front;
  const twice = 2 * through;
  const n = a.aisle.length;
  const m = b.aisle.length;
  let i = 0;
  let j = 0;
  let uu = 0;
  let bk = 0;
  let fr = 0;
  let one = 0;
  let two = 0;
  let last = -1;
  while (i < n || j < m) {
    const nextA = i < n ? a.aisle[i] : Infinity;
    const nextB = j < m ? b.aisle[j] : Infinity;
    const aisle = nextA < nextB ? nextA : nextB;
    let first: number;
    let end: number;
    let gap: number;
    if (nextA === nextB) {
      first = Math.min(a.y[a.from[i]], b.y[b.from[j]]);
      end = Math.max(a.y[a.from[i + 1] - 1], b.y[b.from[j + 1] - 1]);
      gap = sharedGap(a, i++, b, j++);
    } else if (nextA < nextB) {
      first = a.y[a.from[i]];
      end = a.y[a.from[i + 1] - 1];
      gap = a.gap[i++];
    } else {
      first = b.y[b.from[j]];
      end = b.y[b.from[j + 1] - 1];
      gap = b.gap[j++];
    }
    const cb = 2 * (back - first);
    const cf = 2 * (end - front);
    const cg = 2 * (through - gap);
    if (last < 0) {
      uu = through;
      bk = cb;
      fr = cf;
      one = twice;
      two = cg;
    } else {
      const h = 2 * (aisle - last) * pitch;
      const inUU = uu + h;
      const inBack = Math.min(bk, one) + h;
      const inFrnt = Math.min(fr, one) + h;
      const inOne = one + 2 * h;
      const inTwo = two + 2 * h;
      const partial = Math.min(cb, cf, cg);
      const either = Math.min(inBack, inFrnt);
      uu = Math.min(inUU + partial, Math.min(either, inOne, inTwo) + through);
      bk = inBack + cb;
      fr = inFrnt + cf;
      one = Math.min(inUU + through, inOne + partial, Math.min(either, inTwo) + twice);
      two = Math.min(inFrnt + cb, inBack + cf, either + cg, inTwo + partial);
    }
    last = aisle;
  }
  return Math.min(bk, fr, one);
}

/** Walk the sweep backwards and add the edges it chose. Returns the edge count. */
function buildGraph(layout: Layout, aisles: number): number {
  const front = layout.crossAisles[0];
  const back = layout.crossAisles[1];
  const through = back - front;
  const twice = 2 * through;
  let edges = 0;
  const link = (a: number, b: number, times: number): void => {
    for (let t = 0; t < times; t++, edges++) {
      const e = edges * 2;
      used[edges] = 0;
      to[e] = b;
      next[e] = head[a];
      head[a] = e;
      to[e + 1] = a;
      next[e + 1] = head[b];
      head[b] = e + 1;
    }
  };

  // Nodes: in each aisle the front end, each place with a stop, the back end.
  let nodes = 0;
  const ends: number[] = [];
  for (let g = 0; g < aisles; g++) {
    ends.push(nodes);
    head[nodes] = -1;
    nodeItem[nodes++] = aisleFrom[g];
    let y = front;
    for (let i = aisleFrom[g]; i < aisleFrom[g + 1]; i++) {
      if (itemY[i] !== y) {
        y = itemY[i];
        if (y !== back) {
          head[nodes] = -1;
          nodeItem[nodes++] = i;
        }
      }
      // A stop at the back end belongs to the node added after this loop.
      itemNode[i] = y === back && back !== front ? -1 : nodes - 1;
    }
    let i = aisleFrom[g + 1];
    while (i > aisleFrom[g] && itemNode[i - 1] === -1) itemNode[--i] = nodes;
    head[nodes] = -1;
    nodeItem[nodes++] = i;
  }
  ends.push(nodes);
  nodeItem[nodes] = aisleFrom[aisles];

  const last = (aisles - 1) * 5;
  const end = finish(aisles);
  let state = value[last + BACK] === end ? BACK : value[last + FRNT] === end ? FRNT : ONE;

  for (let g = aisles - 1; g >= 0; g--) {
    const cb = costBack[g];
    const cf = costFront[g];
    const cg = costGap[g];
    const partial = Math.min(cb, cf, cg);
    const partialWalk = partial === cb ? FROM_BACK : partial === cf ? FROM_FRONT : GAP;
    let walk: number;
    let came = -1;
    let across = 0;

    if (g === 0) {
      walk = [THROUGH, FROM_BACK, FROM_FRONT, TWICE, GAP][state];
    } else {
      // The same sums as in sweep(), so the values compare equal exactly.
      const h = 2 * (aisleNo[g] - aisleNo[g - 1]) * layout.aislePitch;
      across = h;
      const u = (g - 1) * 5;
      const into = [
        value[u + UU] + h,
        Math.min(value[u + BACK], value[u + ONE]) + h,
        Math.min(value[u + FRNT], value[u + ONE]) + h,
        value[u + ONE] + 2 * h,
        value[u + TWO] + 2 * h,
      ];
      const want = value[g * 5 + state];
      const options: [from: number, walk: number, cost: number][] =
        state === UU
          ? [[UU, partialWalk, partial], [BACK, THROUGH, through], [FRNT, THROUGH, through], [ONE, THROUGH, through], [TWO, THROUGH, through]]
          : state === BACK
            ? [[BACK, FROM_BACK, cb]]
            : state === FRNT
              ? [[FRNT, FROM_FRONT, cf]]
              : state === ONE
                ? [[UU, THROUGH, through], [ONE, partialWalk, partial], [BACK, TWICE, twice], [FRNT, TWICE, twice], [TWO, TWICE, twice]]
                : [[FRNT, FROM_BACK, cb], [BACK, FROM_FRONT, cf], [BACK, GAP, cg], [FRNT, GAP, cg], [TWO, partialWalk, partial]];
      const chosen = options.find(([from, , c]) => into[from] + c === want)!;
      came = chosen[0];
      walk = chosen[1];
    }

    const f = ends[g];
    const b = ends[g + 1] - 1;
    if (walk === THROUGH || walk === TWICE) {
      for (let v = f; v < b; v++) link(v, v + 1, walk === TWICE ? 2 : 1);
    } else if (walk === FROM_BACK) {
      for (let v = itemNode[aisleFrom[g]]; v < b; v++) link(v, v + 1, 2);
    } else if (walk === FROM_FRONT) {
      for (let v = f; v < itemNode[aisleFrom[g + 1] - 1]; v++) link(v, v + 1, 2);
    } else {
      let gap = 0;
      let skip = -1;
      for (let i = aisleFrom[g] + 1; i < aisleFrom[g + 1]; i++) {
        if (itemY[i] - itemY[i - 1] > gap) {
          gap = itemY[i] - itemY[i - 1];
          skip = itemNode[i - 1];
        }
      }
      for (let v = f; v < b; v++) if (v !== skip) link(v, v + 1, 2);
    }

    if (g > 0) {
      const pf = ends[g - 1];
      const pb = f - 1;
      const u = (g - 1) * 5;
      if (came === UU) {
        link(pf, f, 1);
        link(pb, b, 1);
        state = UU;
      } else if (came === BACK) {
        link(pb, b, 2);
        state = value[u + BACK] <= value[u + ONE] ? BACK : ONE;
      } else if (came === FRNT) {
        link(pf, f, 2);
        state = value[u + FRNT] <= value[u + ONE] ? FRNT : ONE;
      } else {
        link(pf, f, 2);
        link(pb, b, 2);
        state = came;
      }
    }
  }
  return edges;
}

/** Exact shortest route in a single-block warehouse, for any number of stops between its cross aisles. */
export function ratliffRosenthal(layout: Layout, stops: Stop[]): Route {
  const n = stops.length;
  if (n === 0) return { order: [], length: 0, exact: true, method: "ratliff-rosenthal" };
  if (layout.crossAisles.length !== 2) throw new Error("Ratliff-Rosenthal needs a single block (two cross aisles)");
  load(layout, stops);
  const aisles = sweep(layout, n + 1);
  const proven = finish(aisles);
  buildGraph(layout, aisles);

  // Hierholzer's walk over every edge once, from the depot back to the depot.
  let start = 0;
  while (itemId[start] !== n) start++;
  let top = 0;
  let steps = 0;
  stack[top++] = itemNode[start];
  while (top > 0) {
    const v = stack[top - 1];
    let e = head[v];
    while (e >= 0 && used[e >> 1]) e = next[e];
    if (e < 0) {
      circuit[steps++] = v;
      top--;
    } else {
      used[e >> 1] = 1;
      head[v] = next[e];
      stack[top++] = to[e];
    }
  }

  const order: number[] = [];
  for (let s = 0; s < steps; s++) {
    const v = circuit[s];
    if (nodeItem[v] < 0) continue;
    for (let i = nodeItem[v]; i < n + 1 && itemNode[i] === v; i++) if (itemId[i] !== n) order.push(itemId[i]);
    nodeItem[v] = -1;
  }
  const length = routeLength(layout, stops, order);
  // The order is read off a tour of the proven length, so the two agree. If they
  // ever did not, the route must not be called proven.
  const exact = order.length === n && Math.abs(length - proven) <= 1e-6 * Math.max(1, proven);
  return { order, length, exact, method: "ratliff-rosenthal" };
}
