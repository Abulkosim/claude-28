import type { Layout, Pick, Stop, Swap, Tour } from "./types";
import { depotStop, distance } from "./layout";
import { SWEEP_MAX_CROSS } from "./routing/blocks";
import { HELD_KARP_MAX } from "./routing/heldKarp";
import { measureBest } from "./routing/index";
import { quickLayout } from "./routing/ratliffRosenthal";

export interface SlotInput {
  layout: Layout;
  /** Where each location is. */
  stops: Map<string, Stop>;
  picks: Pick[];
  tours: Tour[];
  /** Best length of each tour before any swap. */
  best: number[];
  maxSwaps: number;
  /** Steps for measuring, instead of what the size of the log allows. For tests. */
  budget?: number;
}

export interface SlotResult {
  swaps: Swap[];
  curve: number[];
  stops: Record<string, Stop>;
  exact: boolean;
  /** See AuditResult.slotting.cut. */
  cut: boolean;
}

/** A swap has to save at least this many metres over the whole log to be worth a line. */
const MIN_GAIN = 0.01;
/** How many different partners one location is tried with. */
const PARTNERS = 4;
/**
 * How much routing the search may do, in steps of the solvers, so that a log of
 * any size is done in seconds. Counted and not timed: the same log has to give
 * the same swaps on a slow machine. A step is about 7 ns on a laptop. Ranking is
 * the first look at a pair, guessing the same with several blocks, where it is not
 * yet the true saving. When measuring runs out, the swaps that promised most have
 * been looked at first, and the result says that it was cut.
 */
const MAX_RANKING = 300_000_000;
const MAX_GUESSING = 60_000_000;
const MAX_MEASURING = 900_000_000;
/** Trips and carts take longer on a big log, so there the swaps get less: this much less for each pick, but not under the floor. */
const LESS_PER_PICK = 3_500;
const MIN_MEASURING = 350_000_000;

/** Steps to measure a trip of n distinct places on a floor with this many cross aisles. See measureBest. */
function workOf(n: number, cross: number): number {
  if (cross === 2) return 30 + 8 * n;
  const exhaustive = n <= HELD_KARP_MAX ? 100 + n * n * 2 ** n * 0.12 : Infinity;
  if (cross === 3) return Math.min(exhaustive, 400 + 80 * n);
  if (cross === 4) return Math.min(exhaustive, 3000 + 500 * n);
  if (n <= HELD_KARP_MAX) return exhaustive;
  if (cross <= SWEEP_MAX_CROSS) return 40_000 + 3500 * n;
  return 2000 + 14 * n * n;
}

/** One trip with a swap made. */
interface Trip {
  /** Metres the swap saves on this trip. */
  gain: number;
  length: number;
  order: number[] | null;
  /** Both lengths are proven shortest. */
  exact: boolean;
}

interface Candidate {
  a: number;
  b: number;
  /** Trips that visit either location. */
  tours: number[];
  /** Saving in metres: ranked by a quick estimate first, then measured. */
  gain: number;
  /** How many swaps had been made when `gain` was measured. -1: only estimated so far. */
  measuredAt: number;
  /** What was measured, for each of `tours`. */
  trips: Trip[];
}

/**
 * Which busy far locations should trade places with quiet near ones.
 *
 * Three sieves, each finer and slower than the one before:
 *   1. (visits a - visits b) x (depot distance a - depot distance b) picks a few
 *      hundred pairs out of the millions possible.
 *   2. Every trip that touches either location is routed again as if there were
 *      one block. With one block that is already the true saving.
 *   3. With several blocks, a pair that reaches the top is routed again for real.
 * The best pair is applied, then the next. A pair is measured again just before
 * it would be picked, but only on the trips that an applied swap has changed.
 *
 * When a gain is exact: every trip it touches is measured by a proven shortest
 * length, before and after. That is always so with up to four blocks, and with
 * more blocks for trips of 12 or fewer distinct stops. For the rest both
 * lengths are the best found, the gain is an estimate, and `exact` is false. Luck
 * must not pass for a saving there, see `measure`.
 */
export function slot(input: SlotInput, onProgress?: (done: number, total: number) => void): SlotResult {
  const { layout, picks, tours, maxSwaps } = input;
  const codes = [...input.stops.keys()];
  const at = [...input.stops.values()];
  const indexOf = new Map(codes.map((c, i) => [c, i]));
  const visits = new Int32Array(codes.length);
  const toursOf: number[][] = codes.map(() => []);
  // A second visit to a location adds no walking, so each trip is its distinct locations, in recorded order.
  const locsOf = tours.map((tour, t) => {
    const distinct = new Set<number>();
    for (const p of tour.picks) {
      const l = indexOf.get(picks[p].loc)!;
      visits[l]++;
      if (distinct.has(l)) continue;
      distinct.add(l);
      toursOf[l].push(t);
    }
    return [...distinct];
  });

  const best = input.best.slice();
  /** The order behind `best`, for the trips where it is not proven. */
  const orders = new Map<number, number[]>();
  /**
   * Metres by which `best` was beaten here without any swap: by a proof, or by a
   * luckier search. They are not savings, so the curve adds them back.
   */
  let luck = 0;
  const total = (): number => best.reduce((s, l) => s + l, 0) + luck;
  const curve = [total()];
  const swaps: Swap[] = [];
  let exact = true;

  const depot = depotStop(layout);
  const far = Float64Array.from(at, (s) => distance(layout, depot, s));
  const pool = candidates(visits, far, toursOf, maxSwaps);

  const buffer: Stop[] = [];
  const placesOf = (t: number): Stop[] => {
    buffer.length = 0;
    for (const l of locsOf[t]) buffer.push(at[l]);
    return buffer;
  };
  const exchange = (c: Candidate): void => {
    const s = at[c.a];
    at[c.a] = at[c.b];
    at[c.b] = s;
  };

  const cross = layout.crossAisles.length;
  const oneBlock = cross === 2;
  /**
   * The page needs an order for each trip and takes the best it finds. Swaps are
   * measured against the proven length, worked out when a long trip first needs it.
   */
  const settled = Uint8Array.from(locsOf, (locs) => (oneBlock || locs.length <= HELD_KARP_MAX ? 1 : 0));
  const settle = (t: number): void => {
    if (settled[t]) return;
    settled[t] = 1;
    const { length, order } = measureBest(layout, placesOf(t));
    luck += best[t] - length;
    best[t] = length;
    if (order) orders.set(t, order);
  };
  const quick = oneBlock ? layout : quickLayout(layout, at);
  const quickBest = oneBlock ? best : tours.map((_, t) => measureBest(quick, placesOf(t)).length);
  // The quick lengths ignore the middle cross aisles and so run long. Bring them to the true scale.
  const quickTotal = quickBest.reduce((s, l) => s + l, 0);
  const scale = oneBlock || quickTotal === 0 ? 1 : curve[0] / quickTotal;

  const quickWork = (c: Candidate): number => c.tours.reduce((s, t) => s + workOf(locsOf[t].length, 2), 0);
  // With several blocks the ranking is only a guess, so on a huge log every few trips are enough for it.
  const every = oneBlock ? 1 : Math.ceil(pool.reduce((s, c) => s + quickWork(c), 0) / MAX_GUESSING);
  let live: Candidate[] = [];
  /** Pairs the budget did not reach. */
  const missed: Candidate[] = [];
  let work = 0;
  // Best guesses first, so on a huge log it is the weakest pairs that go unranked.
  for (const c of pool) {
    if (oneBlock) work += quickWork(c);
    if (work > MAX_RANKING) {
      missed.push(...pool.slice(pool.indexOf(c)));
      break;
    }
    exchange(c);
    c.trips = c.tours
      .filter((_, k) => k % every === 0)
      .map((t) => {
        const { length, order } = measureBest(quick, placesOf(t));
        return { gain: quickBest[t] - length, length, order, exact: order === null };
      });
    exchange(c);
    c.gain = c.trips.reduce((s, t) => s + t.gain, 0) * scale * every;
    c.measuredAt = oneBlock ? 0 : -1;
    if (c.gain > MIN_GAIN) live.push(c);
  }

  /** Swap count when a trip last changed. */
  const changedAt = new Int32Array(tours.length);
  const stale = (c: Candidate, t: number): boolean => c.measuredAt < 0 || changedAt[t] > c.measuredAt;

  /**
   * A local search can land on a shorter route on one side of a swap by luck. An
   * order for the same places is a route on both sides, so each side is searched
   * from the order found for the other one too, and the better lengths are compared.
   */
  const measure = (c: Candidate): void => {
    c.tours.forEach((t, k) => {
      if (!stale(c, t)) return;
      settle(t);
      const was = orders.get(t);
      exchange(c);
      const after = measureBest(layout, placesOf(t), was);
      exchange(c);
      const before = after.order ? Math.min(best[t], measureBest(layout, placesOf(t), after.order).length) : best[t];
      c.trips[k] = { gain: before - after.length, ...after, exact: !was && !after.order };
    });
    c.gain = c.trips.reduce((s, t) => s + t.gain, 0);
    c.measuredAt = swaps.length;
  };

  let left = input.budget ?? Math.max(MIN_MEASURING, MAX_MEASURING - LESS_PER_PICK * picks.length);
  while (swaps.length < maxSwaps) {
    let c: Candidate | undefined;
    for (const x of live) if (!c || x.gain > c.gain) c = x;
    if (!c || c.gain <= MIN_GAIN) break;
    const old = c.tours.filter((t) => stale(c!, t));
    if (old.length > 0) {
      const need = old.reduce((s, t) => s + workOf(locsOf[t].length, cross) * (settled[t] ? 1 : 2), 0);
      if (need > left) {
        // Too much for what is left. A pair that touches fewer trips may still fit.
        live = live.filter((x) => x !== c);
        missed.push(c);
        continue;
      }
      left -= need;
      measure(c);
      continue;
    }
    exchange(c);
    swaps.push({ a: codes[c.a], b: codes[c.b], aVisits: visits[c.a], bVisits: visits[c.b], gain: c.gain });
    c.tours.forEach((t, k) => {
      const trip = c!.trips[k];
      if (!trip.exact) {
        exact = false;
        luck += best[t] - trip.length - trip.gain;
      }
      if (trip.order) orders.set(t, trip.order);
      else orders.delete(t);
      best[t] = trip.length;
      changedAt[t] = swaps.length;
    });
    curve.push(total());
    const { a, b } = c;
    live = live.filter((x) => x.a !== a && x.a !== b && x.b !== a && x.b !== b);
    onProgress?.(swaps.length, maxSwaps);
  }

  // A missed pair is no loss when the list is full, or when a swap has used one of its locations.
  const taken = new Set(swaps.flatMap((s) => [s.a, s.b]));
  const cut = swaps.length < maxSwaps && missed.some((c) => !taken.has(codes[c.a]) && !taken.has(codes[c.b]));
  return { swaps, curve, stops: Object.fromEntries(codes.map((c, i) => [c, at[i]])), exact, cut };
}

/** Pairs worth measuring, most promising first. */
function candidates(visits: Int32Array, far: Float64Array, toursOf: number[][], maxSwaps: number): Candidate[] {
  if (maxSwaps <= 0) return [];
  const n = visits.length;
  const shortlist = Math.max(150, 3 * maxSwaps);
  const all = Array.from({ length: n }, (_, i) => i);
  const busy = all
    .filter((l) => visits[l] > 0)
    .sort((p, q) => visits[q] * far[q] - visits[p] * far[p] || p - q)
    .slice(0, shortlist);
  if (busy.length === 0) return [];
  // The quiet side is judged against a typical member of the busy side.
  const mean = (v: ArrayLike<number>): number => busy.reduce((s, l) => s + v[l], 0) / busy.length;
  const v = mean(visits);
  const d = mean(far);
  const room = (l: number): number => Math.max(0, v - visits[l]) * Math.max(0, d - far[l]);
  const quiet = all
    .filter((l) => room(l) > 0)
    .sort((p, q) => room(q) - room(p) || p - q)
    .slice(0, shortlist);

  const pairs: { a: number; b: number; score: number }[] = [];
  for (const a of busy) {
    for (const b of quiet) {
      if (visits[a] > visits[b] && far[a] > far[b]) pairs.push({ a, b, score: (visits[a] - visits[b]) * (far[a] - far[b]) });
    }
  }
  pairs.sort((p, q) => q.score - p.score || p.a - q.a || p.b - q.b);

  const used = new Int32Array(n);
  const out: Candidate[] = [];
  for (const { a, b } of pairs) {
    if (used[a] >= PARTNERS || used[b] >= PARTNERS) continue;
    used[a]++;
    used[b]++;
    const tours = [...new Set([...toursOf[a], ...toursOf[b]])].sort((p, q) => p - q);
    out.push({ a, b, tours, gain: 0, measuredAt: -1, trips: [] });
    if (out.length >= 8 * maxSwaps) break;
  }
  return out;
}
