import type { BatchTour, Layout, Pick, Stop, Tour } from "./types";
import { routeBest } from "./routing/index";
import { joinedLength, quickLayout, sweepOrder } from "./routing/ratliffRosenthal";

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
 * At most this many carts are compared with each other at a time. Comparing every
 * pair costs the square of it, and a cart of four finds good company among 200.
 */
const POOL = 200;
/** On a log with very many carts the pools shrink, down to this, so that the work grows with the log and not faster. */
const SMALL_POOL = 80;
const MANY_CARTS = 20_000;
const EPS = 1e-9;

/** One or more loads that go together. A load is one order in one recorded tour. */
interface Cart {
  /** Pick indices in visiting order. */
  picks: number[];
  length: number;
  exact: boolean;
  picker: string;
  /** How many loads are on it. */
  size: number;
  /** First and last start among its loads: when the load's own first pick was made. */
  from: number;
  to: number;
  /** The same for the orders the loads belong to. An order split over two trips started on the first one. */
  orderFrom: number;
  orderTo: number;
  /** The recorded tours its picks come from. */
  tours: number[];
}

/**
 * How much less walking if orders shared a cart. Orders can share one when they
 * all start within the window of the earliest of them. Carts are joined pair by
 * pair, largest saving first (G. Clarke and J. W. Wright, "Scheduling of vehicles
 * from a central depot", Operations Research 12(4), 1964).
 *
 * This is done twice: with single orders regrouped from scratch, and with the
 * recorded tours kept whole and joined where that saves walking. Tours that share
 * a cart either way are compared as one group, and each group takes the shorter
 * result. The second way starts from the recorded tours and only ever improves
 * on them, so the total can't be worse than the recorded tours in best order.
 *
 * A tour with a pick that has no order id is left as it was recorded: nobody can
 * say which order that pick would have to stay with.
 */
export function batch(input: BatchInput, onProgress?: (done: number, total: number) => void): { tours: BatchTour[]; total: number } {
  const { picks, tours } = input;
  const orderStart = new Map<string, number>();
  for (const tour of tours) {
    for (const p of tour.picks) {
      const { order, t } = picks[p];
      const known = orderStart.get(order);
      if (known === undefined || t < known) orderStart.set(order, t);
    }
  }

  const asRecorded: Cart[] = [];
  const whole: Cart[] = [];
  const single: Cart[] = [];
  let mixed = false;
  tours.forEach((tour, t) => {
    if (tour.picks.length === 0) return;
    const byOrder = new Map<string, number[]>();
    for (const p of tour.picks) {
      const list = byOrder.get(picks[p].order);
      if (list) list.push(p);
      else byOrder.set(picks[p].order, [p]);
    }
    const loads = [...byOrder].map(([order, list]): Cart => {
      const from = list.reduce((min, p) => Math.min(min, picks[p].t), Infinity);
      const began = orderStart.get(order)!;
      return { picks: list, length: 0, exact: true, picker: tour.picker, size: 1, from, to: from, orderFrom: began, orderTo: began, tours: [t] };
    });
    const { order, length, exact } = input.best[t];
    const cart = { ...together(loads), picks: order.map((k) => tour.picks[k]), length, exact, tours: [t] };
    if (byOrder.has("")) asRecorded.push(cart);
    else {
      whole.push(cart);
      if (loads.length === 1) single.push(cart);
      else {
        mixed = true;
        for (const load of loads) single.push({ ...load, ...route(input, load.picks) });
      }
    }
  });

  const merge = merger(input);
  const share = mixed ? 0.5 : 1;
  const kept = joinAll(whole, input, merge, (f) => onProgress?.(f * share, 1));
  let carts = kept;
  if (mixed) carts = shorter(kept, joinAll(single, input, merge, (f) => onProgress?.(share + f * share, 1)), tours.length);

  const result = [...asRecorded, ...carts].map((c): BatchTour => ({
    picker: c.picker,
    start: c.from,
    orders: [...new Set(c.picks.map((p) => picks[p].order).filter((o) => o !== ""))],
    picks: c.picks,
    length: c.length,
    exact: c.exact,
  }));
  result.sort((a, b) => a.start - b.start);
  return { tours: result, total: result.reduce((s, c) => s + c.length, 0) };
}

/** Everything about a joined cart except its route. */
function together(parts: Cart[]): Cart {
  const first = parts.reduce((a, b) => (b.from < a.from ? b : a));
  const joined = { ...first, size: 0, tours: [...new Set(parts.flatMap((c) => c.tours))] };
  for (const c of parts) {
    joined.size += c.size;
    joined.to = Math.max(joined.to, c.to);
    joined.orderFrom = Math.min(joined.orderFrom, c.orderFrom);
    joined.orderTo = Math.max(joined.orderTo, c.orderTo);
  }
  return joined;
}

interface Routed {
  picks: number[];
  length: number;
  exact: boolean;
}

function route(input: BatchInput, all: number[]): Routed {
  const r = routeBest(input.layout, all.map((p) => input.stopOf[p]));
  return { picks: r.order.map((k) => all[k]), length: r.length, exact: r.exact };
}

/** For each group of tours that either result ties together, the carts of the shorter one. */
function shorter(a: Cart[], b: Cart[], tours: number): Cart[] {
  const link = Array.from({ length: tours }, (_, t) => t);
  const root = (t: number): number => {
    while (link[t] !== t) t = link[t] = link[link[t]];
    return t;
  };
  for (const c of [...a, ...b]) for (const t of c.tours) link[root(t)] = root(c.tours[0]);
  const lead = new Float64Array(tours);
  for (const c of a) lead[root(c.tours[0])] += c.length;
  for (const c of b) lead[root(c.tours[0])] -= c.length;
  return [...a.filter((c) => lead[root(c.tours[0])] <= EPS), ...b.filter((c) => lead[root(c.tours[0])] > EPS)];
}

/**
 * Join carts over the whole log. Where the log pauses for longer than the window
 * it can be cut without losing anything. A busier stretch has to be cut into
 * pools, and two orders a minute apart can land in different ones, so what is
 * left with room is pooled once more, with the cuts in other places.
 */
function joinAll(carts: Cart[], input: BatchInput, merge: (pool: Cart[]) => Cart[], onProgress: (share: number) => void): Cart[] {
  const windowMs = input.batchWindowMin * 60_000;
  // Sorting is stable, so carts that start together stay in log order.
  const size = Math.max(SMALL_POOL, Math.min(POOL, Math.floor((POOL * MANY_CARTS) / carts.length)));
  const byStart = [...carts].sort((a, b) => a.from - b.from);
  const out: Cart[] = [];
  const again: Cart[] = [];
  let done = 0;
  for (let i = 0; i < byStart.length; ) {
    let end = i + 1;
    while (end < byStart.length && byStart[end].from - byStart[end - 1].from <= windowMs) end++;
    const parts = Math.ceil((end - i) / size);
    for (let k = 0; k < parts; k++) {
      const pool = byStart.slice(i + Math.floor(((end - i) * k) / parts), i + Math.floor(((end - i) * (k + 1)) / parts));
      for (const c of merge(pool)) (parts > 1 && c.size < input.cartOrders ? again : out).push(c);
      done += pool.length;
      onProgress((0.9 * done) / byStart.length);
    }
    i = end;
  }
  again.sort((a, b) => a.from - b.from);
  for (let i = 0; i < again.length; ) {
    const end = i === 0 ? size / 2 : i + size;
    out.push(...merge(again.slice(i, end)));
    i = end;
  }
  onProgress(1);
  return out;
}

// Savings between the carts of one pool, reused from pool to pool.
const saving = new Float64Array(POOL * POOL);

/** Clarke-Wright merging inside one pool. */
function merger(input: BatchInput): (carts: Cart[]) => Cart[] {
  const { layout, stopOf, cartOrders } = input;
  const windowMs = input.batchWindowMin * 60_000;
  // Savings are ranked by the single-block length, which takes well under a
  // microsecond. With one block it is the true length. With more it ignores the
  // middle cross aisles, so it only ranks, and the final carts are routed for real.
  const ranking = quickLayout(layout, stopOf);

  return (carts) => {
    const n = carts.length;
    const now = [...carts];
    const members = carts.map((_, i) => [i]);
    const swept = carts.map((c) => sweepOrder(ranking, c.picks.map((p) => stopOf[p])));
    const length = Float64Array.from(swept, (s) => joinedLength(ranking, s, NOTHING));
    const bestWith = new Int32Array(n).fill(-1);
    const bestSaving = new Float64Array(n);
    /** Carts that can still take something, in log order. Joined and full ones leave the list. */
    let open = Array.from({ length: n }, (_, i) => i).filter((i) => carts[i].size < cartOrders);
    const gone = new Uint8Array(n);

    // The numbers that say who fits with whom, side by side in memory: every pair is asked.
    const size = new Float64Array(n);
    const from = new Float64Array(n);
    const to = new Float64Array(n);
    const orderFrom = new Float64Array(n);
    const orderTo = new Float64Array(n);
    const note = (i: number): void => {
      ({ size: size[i], from: from[i], to: to[i], orderFrom: orderFrom[i], orderTo: orderTo[i] } = now[i]);
    };
    for (let i = 0; i < n; i++) note(i);
    const fits = (i: number, j: number): boolean =>
      size[i] + size[j] <= cartOrders &&
      Math.max(to[i], to[j]) - Math.min(from[i], from[j]) <= windowMs &&
      Math.max(orderTo[i], orderTo[j]) - Math.min(orderFrom[i], orderFrom[j]) <= windowMs;

    // Most pairs can't win, and it shows without routing them: a joined trip is
    // at least as long as the longer of the two, so it saves at most the shorter
    // one. Pairs start with that limit, stored as a negative number, and are
    // routed only when the limit beats the best partner found so far.
    const unmeasured = (i: number, j: number): void => {
      saving[i * n + j] = saving[j * n + i] = fits(i, j) ? -Math.min(length[i], length[j]) : 0;
    };
    const offer = (i: number, j: number): void => {
      let s = saving[i * n + j];
      if (s < 0 && -s > bestSaving[i]) {
        s = Math.max(0, length[i] + length[j] - joinedLength(ranking, swept[i], swept[j]));
        saving[i * n + j] = saving[j * n + i] = s;
      }
      if (s > bestSaving[i]) {
        bestSaving[i] = s;
        bestWith[i] = j;
      }
    };
    const rescan = (i: number): void => {
      bestWith[i] = -1;
      bestSaving[i] = EPS;
      // No partner can save more than this cart's own walk, so stop at the first that saves all of it.
      const most = length[i] - EPS;
      for (const j of open) {
        if (bestSaving[i] >= most) break;
        if (j !== i) offer(i, j);
      }
    };
    for (const i of open) {
      for (const j of open) {
        if (j >= i) break;
        unmeasured(i, j);
      }
    }
    for (const i of open) rescan(i);

    for (;;) {
      let i = -1;
      for (const k of open) if (bestWith[k] >= 0 && (i < 0 || bestSaving[k] > bestSaving[i])) i = k;
      if (i < 0) break;
      const j = bestWith[i];
      gone[j] = 1;
      now[i] = together([now[i], now[j]]);
      note(i);
      members[i].push(...members[j]);
      const full = now[i].size >= cartOrders;
      open = open.filter((k) => k !== j && !(full && k === i));
      if (!full) {
        swept[i] = sweepOrder(ranking, members[i].flatMap((k) => carts[k].picks.map((p) => stopOf[p])));
        length[i] = joinedLength(ranking, swept[i], NOTHING);
        for (const k of open) if (k !== i) unmeasured(i, k);
        rescan(i);
      }
      for (const k of open) {
        if (k === i) continue;
        if (bestWith[k] === i || bestWith[k] === j) rescan(k);
        else if (!full) offer(k, i);
      }
    }

    const out: Cart[] = [];
    for (let i = 0; i < n; i++) {
      if (gone[i]) continue;
      const parts = members[i].map((k) => carts[k]);
      if (parts.length === 1) {
        out.push(parts[0]);
        continue;
      }
      const joined = route(input, parts.flatMap((c) => c.picks));
      // With several blocks the ranking can mislead. Don't join what is shorter apart.
      if (joined.length <= parts.reduce((s, c) => s + c.length, 0)) out.push({ ...now[i], ...joined });
      else out.push(...parts);
    }
    return out;
  };
}

const NOTHING = { aisle: new Float64Array(0), from: new Int32Array(1), gap: new Float64Array(0), y: new Float64Array(0) };
