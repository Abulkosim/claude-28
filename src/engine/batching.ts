import type { BatchTour, Layout, Pick, Stop, Tour } from "./types";
import { routeBest } from "./routing/index";
import { quickLayout, ratliffRosenthalLength } from "./routing/ratliffRosenthal";

/** The parts of a trip's best route that batching needs. */
export interface BestRoute {
  length: number;
  /** Positions in tour.picks, in visiting order. */
  order: number[];
  exact: boolean;
}

export interface BatchInput {
  layout: Layout;
  picks: Pick[];
  tours: Tour[];
  /** Where each pick is, by pick index. */
  stopOf: Stop[];
  /** Best route of each recorded tour, with those stops. */
  best: BestRoute[];
  cartOrders: number;
  batchWindowMin: number;
}

/**
 * Busy windows are cut into pools of this many orders, in time order. Comparing
 * every pair costs the square of the pool, and a cart of four finds good company
 * among 200 orders.
 */
const POOL = 200;
const EPS = 1e-9;

/** Something that goes on a cart whole: one order of a tour, or a whole recorded tour. */
interface Load {
  tour: number;
  start: number;
  /** How many orders it takes up on the cart. */
  size: number;
  picks: number[];
}

interface Cart {
  loads: Load[];
  /** Pick indices in visiting order. */
  picks: number[];
  length: number;
  exact: boolean;
}

/** True when any pick carries an order id. Without one there is nothing to regroup. */
export function hasOrders(picks: Pick[]): boolean {
  return picks.some((p) => p.order !== "");
}

/**
 * How much less walking if orders shared a cart. A load is the picks of one
 * order in one recorded tour. Loads that start in the same time window are
 * merged pair by pair, largest saving first (G. Clarke and J. W. Wright,
 * "Scheduling of vehicles from a central depot", Operations Research 12(4), 1964).
 *
 * A recorded tour can carry orders that start in different windows, so one
 * window's cost can't always be compared with the recorded one alone. Windows
 * linked by such a tour are compared together. Each group takes the shorter of
 *   - single orders regrouped from scratch, and
 *   - recorded tours kept whole, and joined where that saves walking.
 * The second starts from the recorded grouping and only ever improves it, so the
 * total can't be worse than the recorded tours in their best order.
 */
export function batch(input: BatchInput, onProgress?: (done: number, total: number) => void): { tours: BatchTour[]; total: number } {
  const { picks, tours } = input;
  const windowMs = Math.max(1, input.batchWindowMin * 60_000);

  const singles: Load[] = [];
  let logStart = Infinity;
  tours.forEach((tour, t) => {
    const byOrder = new Map<string, Load>();
    for (const p of tour.picks) {
      const { order, t: time } = picks[p];
      let load = byOrder.get(order);
      if (!load) {
        load = { tour: t, start: time, size: 1, picks: [] };
        byOrder.set(order, load);
        singles.push(load);
      }
      load.picks.push(p);
      if (time < load.start) load.start = time;
      if (time < logStart) logStart = time;
    }
  });
  // Sorting is stable, so loads that start together stay in log order.
  singles.sort((a, b) => a.start - b.start);

  const pools: Load[][] = [];
  for (let i = 0; i < singles.length; ) {
    const w = Math.floor((singles[i].start - logStart) / windowMs);
    let end = i;
    while (end < singles.length && Math.floor((singles[end].start - logStart) / windowMs) === w) end++;
    const parts = Math.ceil((end - i) / POOL);
    for (let k = 0; k < parts; k++) {
      pools.push(singles.slice(i + Math.floor(((end - i) * k) / parts), i + Math.floor(((end - i) * (k + 1)) / parts)));
    }
    i = end;
  }

  // Link pools that share a recorded tour.
  const link = pools.map((_, i) => i);
  const root = (i: number): number => {
    while (link[i] !== i) i = link[i] = link[link[i]];
    return i;
  };
  const poolOfTour = new Int32Array(tours.length).fill(-1);
  const straddles = new Uint8Array(tours.length);
  const wholes: (Load | undefined)[] = [];
  pools.forEach((pool, i) => {
    for (const load of pool) {
      const t = load.tour;
      const whole = wholes[t];
      if (!whole) {
        wholes[t] = { ...load, picks: tours[t].picks };
        poolOfTour[t] = i;
        continue;
      }
      whole.size += load.size;
      if (poolOfTour[t] !== i) {
        straddles[t] = 1;
        const a = root(poolOfTour[t]);
        const b = root(i);
        link[Math.max(a, b)] = Math.min(a, b);
      }
    }
  });

  const recorded = (load: Load): Cart => {
    const { order, length, exact } = input.best[load.tour];
    const all = tours[load.tour].picks;
    return { loads: [load], picks: order.map((k) => all[k]), length, exact };
  };
  const groups = new Map<number, number[]>();
  pools.forEach((_, i) => {
    const r = root(i);
    const g = groups.get(r);
    if (g) g.push(i);
    else groups.set(r, [i]);
  });

  const merge = merger(input);
  const carts: Cart[] = [];
  let done = 0;
  for (const members of groups.values()) {
    // When every tour here carries one order, both ways of grouping are the same.
    const mixed = members.some((i) => pools[i].some((load) => wholes[load.tour]!.size > 1));
    const kept: Cart[] = [];
    const fresh: Cart[] = [];
    for (const i of members) {
      const whole: Cart[] = [];
      for (const t of new Set(pools[i].map((load) => load.tour))) {
        // A tour whose orders start too far apart to share a cart under the
        // window rule is not joined with others. It stays as it was, counted once.
        if (!straddles[t]) whole.push(recorded(wholes[t]!));
        else if (poolOfTour[t] === i) kept.push(recorded(wholes[t]!));
      }
      kept.push(...merge(whole));
      if (mixed) {
        fresh.push(...merge(pools[i].map((load) => (wholes[load.tour]!.size === 1 ? recorded(load) : route(input, [load])))));
      }
      onProgress?.(++done, pools.length);
    }
    const sum = (list: Cart[]): number => list.reduce((s, c) => s + c.length, 0);
    carts.push(...(mixed && sum(fresh) < sum(kept) ? fresh : kept));
  }

  const result = carts.map((c): BatchTour => {
    const first = c.loads.reduce((a, b) => (b.start < a.start ? b : a));
    return {
      picker: tours[first.tour].picker,
      start: first.start,
      orders: [...new Set(c.picks.map((p) => picks[p].order).filter((o) => o !== ""))],
      picks: c.picks,
      length: c.length,
      exact: c.exact,
    };
  });
  result.sort((a, b) => a.start - b.start);
  return { tours: result, total: result.reduce((s, c) => s + c.length, 0) };
}

function route(input: BatchInput, loads: Load[]): Cart {
  const all = loads.flatMap((l) => l.picks);
  const r = routeBest(input.layout, all.map((p) => input.stopOf[p]));
  return { loads, picks: r.order.map((k) => all[k]), length: r.length, exact: r.exact };
}

/** Clarke-Wright merging inside one pool. */
function merger(input: BatchInput): (carts: Cart[]) => Cart[] {
  const { layout, stopOf, cartOrders } = input;
  // Savings are ranked by the single-block length, which takes well under a
  // microsecond. With one block it is the true length. With more it ignores the
  // middle cross aisles, so it only ranks, and the final carts are routed for real.
  const ranking = quickLayout(layout, stopOf);

  const buffer: Stop[] = [];
  const lengthOf = (a: Stop[], b: Stop[]): number => {
    buffer.length = 0;
    for (const s of a) buffer.push(s);
    for (const s of b) buffer.push(s);
    return ratliffRosenthalLength(ranking, buffer);
  };

  // The solver sorts what it is given. Handing it sorted halves saves most of that work.
  const inOrder = (s: Stop[]): Stop[] => s.sort((a, b) => a.aisle - b.aisle || a.y - b.y);

  return (carts) => {
    const n = carts.length;
    const stops = carts.map((c) => inOrder(c.picks.map((p) => stopOf[p])));
    const size = carts.map((c) => c.loads.reduce((s, l) => s + l.size, 0));
    const members = carts.map((_, i) => [i]);
    const length = stops.map((s) => lengthOf(s, []));
    const saving = new Float64Array(n * n);
    const bestWith = new Int32Array(n).fill(-1);
    const bestSaving = new Float64Array(n);
    const alive = new Uint8Array(n).fill(1);

    // Most pairs can't win, and it shows without routing them: a joined trip is
    // at least as long as the longer of the two, so it saves at most the shorter
    // one. Pairs start with that limit, stored as a negative number, and are
    // routed only when the limit beats the best partner found so far.
    const unmeasured = (i: number, j: number): void => {
      const fits = size[i] + size[j] <= cartOrders;
      saving[i * n + j] = saving[j * n + i] = fits ? -Math.min(length[i], length[j]) : 0;
    };
    const offer = (i: number, j: number): void => {
      let s = saving[i * n + j];
      if (s < 0 && -s > bestSaving[i]) {
        s = length[i] + length[j] - lengthOf(stops[i], stops[j]);
        saving[i * n + j] = saving[j * n + i] = Math.max(0, s);
      }
      if (s > bestSaving[i]) {
        bestSaving[i] = s;
        bestWith[i] = j;
      }
    };
    const rescan = (i: number): void => {
      bestWith[i] = -1;
      bestSaving[i] = EPS;
      for (let j = 0; j < n; j++) if (alive[j] && j !== i) offer(i, j);
    };
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) unmeasured(i, j);
    for (let i = 0; i < n; i++) rescan(i);

    for (;;) {
      let i = -1;
      for (let k = 0; k < n; k++) if (alive[k] && bestWith[k] >= 0 && (i < 0 || bestSaving[k] > bestSaving[i])) i = k;
      if (i < 0) break;
      const j = bestWith[i];
      alive[j] = 0;
      length[i] = lengthOf(stops[i], stops[j]);
      stops[i] = inOrder([...stops[i], ...stops[j]]);
      size[i] += size[j];
      members[i].push(...members[j]);
      for (let k = 0; k < n; k++) if (alive[k] && k !== i) unmeasured(i, k);
      rescan(i);
      for (let k = 0; k < n; k++) {
        if (!alive[k] || k === i) continue;
        if (bestWith[k] === i || bestWith[k] === j) rescan(k);
        else offer(k, i);
      }
    }

    const out: Cart[] = [];
    for (let i = 0; i < n; i++) {
      if (!alive[i]) continue;
      const parts = members[i].map((k) => carts[k]);
      if (parts.length === 1) {
        out.push(parts[0]);
        continue;
      }
      const joined = route(input, parts.flatMap((c) => c.loads));
      // With several blocks the ranking can mislead. Don't join what is shorter apart.
      if (joined.length <= parts.reduce((s, c) => s + c.length, 0)) out.push(joined);
      else out.push(...parts);
    }
    return out;
  };
}
