import type { Layout, Pick, Stop, Swap, Tour } from "./types";
import { depotStop, distance } from "./layout";
import { bestLength } from "./routing/index";
import { quickLayout } from "./routing/ratliffRosenthal";

export interface SlotInput {
  layout: Layout;
  stops: Record<string, Stop>;
  picks: Pick[];
  tours: Tour[];
  /** Best length of each tour before any swap. */
  best: number[];
  maxSwaps: number;
}

export interface SlotResult {
  swaps: Swap[];
  curve: number[];
  stops: Record<string, Stop>;
}

/** A swap has to save at least this many metres over the whole log to be worth a line. */
const MIN_GAIN = 0.01;
/** How many different partners one location is tried with. */
const PARTNERS = 4;
/** Trips re-routed while measuring, at most: keeps big logs in seconds. */
const MAX_REROUTES = 600_000;
/** The same for warehouses with several blocks, where one trip takes a hundred times longer. */
const MAX_REROUTES_BLOCKS = 300_000;

interface Candidate {
  a: number;
  b: number;
  /** Trips that visit either location. */
  tours: number[];
  /** Saving in metres: ranked by a quick estimate first, then measured. */
  gain: number;
  /** How many swaps had been made when `gain` was measured. -1: only estimated so far. */
  measuredAt: number;
  /** Length of each trip in `tours` with the swap made, from that measurement. */
  lengths: number[];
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
 * The best pair is applied, then the next. A measurement goes stale only when an
 * applied swap changed one of its trips, so a pair is measured again just before
 * it would be picked. Every gain reported is a true one, after the swaps before it.
 */
export function slot(input: SlotInput, onProgress?: (done: number, total: number) => void): SlotResult {
  const { layout, picks, tours, maxSwaps } = input;
  const codes = Object.keys(input.stops);
  const at = codes.map((c) => input.stops[c]);
  const indexOf = new Map(codes.map((c, i) => [c, i]));
  const visits = new Int32Array(codes.length);
  const toursOf: number[][] = codes.map(() => []);
  const locsOf = tours.map((tour, t) =>
    tour.picks.map((p) => {
      const l = indexOf.get(picks[p].loc)!;
      visits[l]++;
      const list = toursOf[l];
      if (list[list.length - 1] !== t) list.push(t);
      return l;
    }),
  );

  const best = input.best.slice();
  const total = (): number => best.reduce((s, l) => s + l, 0);
  const curve = [total()];
  const swaps: Swap[] = [];

  const depot = depotStop(layout);
  const far = Float64Array.from(at, (s) => distance(layout, depot, s));
  const pool = candidates(visits, far, toursOf, maxSwaps);

  const buffer: Stop[] = [];
  const reroute = (t: number, on = layout): number => {
    buffer.length = 0;
    for (const l of locsOf[t]) buffer.push(at[l]);
    return bestLength(on, buffer);
  };
  const exchange = (c: Candidate): void => {
    const s = at[c.a];
    at[c.a] = at[c.b];
    at[c.b] = s;
  };
  const gainOf = (c: Candidate, before: number[], on = layout): number => {
    exchange(c);
    c.lengths = c.tours.map((t) => reroute(t, on));
    exchange(c);
    return c.tours.reduce((sum, t, k) => sum + before[t] - c.lengths[k], 0);
  };

  const oneBlock = layout.crossAisles.length === 2;
  let budget = oneBlock ? MAX_REROUTES : MAX_REROUTES_BLOCKS;
  let live: Candidate[] = [];
  const quick = oneBlock ? layout : quickLayout(layout, at);
  const quickBest = oneBlock ? best : tours.map((_, t) => reroute(t, quick));
  // The quick lengths ignore the middle cross aisles and so run long. Bring them to the true scale.
  const quickTotal = quickBest.reduce((s, l) => s + l, 0);
  const scale = quickTotal > 0 ? curve[0] / quickTotal : 1;
  // Best guesses first, so on a huge log it is the weakest pairs that go unranked.
  let ranked = 0;
  for (const c of pool) {
    if (ranked > MAX_REROUTES) break;
    ranked += c.tours.length;
    c.gain = gainOf(c, quickBest, quick) * scale;
    c.measuredAt = oneBlock ? 0 : -1;
    if (c.gain > MIN_GAIN) live.push(c);
  }

  /** Swap count when a trip last changed. */
  const changedAt = new Int32Array(tours.length);
  while (swaps.length < maxSwaps) {
    let c: Candidate | undefined;
    for (const x of live) if (!c || x.gain > c.gain) c = x;
    if (!c || c.gain <= MIN_GAIN) break;
    if (c.measuredAt < 0 || c.tours.some((t) => changedAt[t] > c.measuredAt)) {
      budget -= c.tours.length;
      if (budget < 0) break;
      c.gain = gainOf(c, best);
      c.measuredAt = swaps.length;
      continue;
    }
    exchange(c);
    swaps.push({ a: codes[c.a], b: codes[c.b], aVisits: visits[c.a], bVisits: visits[c.b], gain: c.gain });
    c.tours.forEach((t, k) => {
      best[t] = c!.lengths[k];
      changedAt[t] = swaps.length;
    });
    curve.push(total());
    const { a, b } = c;
    live = live.filter((x) => x.a !== a && x.a !== b && x.b !== a && x.b !== b);
    onProgress?.(swaps.length, maxSwaps);
  }

  return { swaps, curve, stops: Object.fromEntries(codes.map((c, i) => [c, at[i]])) };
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
    out.push({ a, b, tours, gain: 0, measuredAt: -1, lengths: [] });
    if (out.length >= 8 * maxSwaps) break;
  }
  return out;
}
