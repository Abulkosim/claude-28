import type { AuditInput, AuditResult, Layout, Stop } from "../engine/types";
import { bestCross, depotStop } from "../engine/layout";

/** Walking speed used to place a picker between two picks. */
const SPEED = 1.2 / 1000; // metres per ms
const MAX_LEAD = 3 * 60_000;
/** Replay skips stretches longer than this in which nobody is on a trip. */
const IDLE_MIN = 10 * 60_000;

/**
 * The lines people can walk on, each cut at every place a route can start,
 * turn or stop. Lines 0..aisles-1 are the aisles, the rest are cross aisles.
 * Because every stop is itself a cut, a route covers whole cells only and
 * cell lengths add up to exact route lengths.
 */
export interface Lines {
  count: number;
  aisles: number;
  /** Position of each cut along its line, metres. Line l owns first[l] .. first[l+1]-1. */
  pos: Float64Array;
  first: Int32Array;
}

/**
 * A run is a straight walk along one line, from cut `from` to cut `to`
 * (indices into Lines.pos), between two moments. Runs are stored trip by trip,
 * in walking order.
 */
export interface Runs {
  n: number;
  line: Int32Array;
  from: Int32Array;
  to: Int32Array;
  t0: Float64Array;
  t1: Float64Array;
  /** 1 where the recorded route walks a cell more often than the best route does. */
  red: Uint8Array;
  /**
   * How much of the run counts as wasted, 0..1. Where a trip strays from its
   * best route it also skips stretches that route needs, so its excess is
   * longer than what it wasted. Every excess run of a trip carries the same
   * share, waste / excess, and the trip's shares add up to its waste.
   * Multiples of 2^-32, so sums of them are exact in any order.
   */
  waste: Float64Array;
  /** Runs of trip k are tour[k] .. tour[k+1]-1. */
  tour: Int32Array;
  /** Run indices sorted by the moment they are finished. */
  byEnd: Int32Array;
  /** Leg number: the run leads to stop number `leg` of the trip (the last leg leads to the door). */
  leg: Int32Array;
}

export interface LineMetres {
  walked: number[];
  best: number[];
  extra: number[];
}

export interface Shift {
  layout: Layout;
  /** First and last moment of the replay, ms. */
  span: [number, number];
  /** Cumulative metres at time t, clamped to the span. walked - best === wasted at every moment. */
  metresAt(t: number): { walked: number; best: number; wasted: number };
  /** How many times aisle i was entered over the whole shift. */
  aisleTraffic: { walked: number[]; best: number[] };
  /**
   * Metres walked inside aisle i over the whole shift, and `extra`, the wasted
   * ones of those: the red drawn there. All the extras, cross aisles included,
   * add up to walked - best.
   */
  aisleMetres: LineMetres;
  /** The same for each cross aisle, front first. */
  crossMetres: LineMetres;

  // ── used by the drawing ──
  lines: Lines;
  walked: Runs;
  best: Runs;
  /** When trip k leaves the door and is back at it, recorded and best. */
  trips: { t0: Float64Array; t1: Float64Array; bestT1: Float64Array };
  /** Every place that was picked from, and how many picks it had. */
  visits: { aisle: number; y: number; picks: number }[];
  /** Moments when nobody is on a trip, in order. The replay clock jumps over them. */
  idle: [number, number][];
  /** Stop of every pick of trip k in recorded order, and the best order of those. */
  tourStops(k: number): Stop[];
  bestOrder(k: number): number[];
  totals: { walked: number; best: number; trips: number };
}

export function runLength(lines: Lines, r: Runs, i: number): number {
  return Math.abs(lines.pos[r.to[i]] - lines.pos[r.from[i]]);
}

class RunList {
  line: number[] = [];
  from: number[] = [];
  to: number[] = [];
  t0: number[] = [];
  t1: number[] = [];
  red: number[] = [];
  leg: number[] = [];
  tour: number[] = [0];

  add(line: number, from: number, to: number, t0: number, t1: number, red: number, leg: number) {
    this.line.push(line);
    this.from.push(from);
    this.to.push(to);
    this.t0.push(t0);
    this.t1.push(t1);
    this.red.push(red);
    this.leg.push(leg);
  }
  endTour() {
    this.tour.push(this.line.length);
  }
  done(): Runs {
    const n = this.line.length;
    const t1 = Float64Array.from(this.t1);
    return {
      n,
      line: Int32Array.from(this.line),
      from: Int32Array.from(this.from),
      to: Int32Array.from(this.to),
      t0: Float64Array.from(this.t0),
      t1,
      red: Uint8Array.from(this.red),
      waste: new Float64Array(n),
      tour: Int32Array.from(this.tour),
      byEnd: sortedIndex(t1),
      leg: Int32Array.from(this.leg),
    };
  }
}

/** Indices of `v` in ascending order of value. Packs value and index into one float so a native typed sort can do the work. */
function sortedIndex(v: Float64Array): Int32Array {
  const n = v.length;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++) {
    if (v[i] < lo) lo = v[i];
    if (v[i] > hi) hi = v[i];
  }
  const step = Math.max(1, ((hi - lo) * n) / 2 ** 51);
  const keys = new Float64Array(n);
  for (let i = 0; i < n; i++) keys[i] = Math.floor((v[i] - lo) / step) * n + i;
  keys.sort();
  const out = new Int32Array(n);
  for (let i = 0; i < n; i++) out[i] = keys[i] % n;
  // Values that fell in the same step may still be out of order.
  for (let i = 1; i < n; i++) {
    const x = out[i];
    let j = i - 1;
    while (j >= 0 && v[out[j]] > v[x]) {
      out[j + 1] = out[j];
      j--;
    }
    out[j + 1] = x;
  }
  return out;
}

/** How many runs are finished at time t. */
export function finishedAt(r: Runs, t: number): number {
  let lo = 0;
  let hi = r.n;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (r.t1[r.byEnd[m]] <= t) lo = m + 1;
    else hi = m;
  }
  return lo;
}

/** The first run of trip k that is not finished at t, or tour[k+1] when all are. */
export function currentRun(r: Runs, k: number, t: number): number {
  let lo = r.tour[k];
  let hi = r.tour[k + 1];
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (r.t1[m] <= t) lo = m + 1;
    else hi = m;
  }
  return lo;
}

/** Trips under way at t: the unfinished run each one is on (or about to start) and how much of it is walked. */
export function eachActive(
  shift: Shift,
  view: "walked" | "best",
  t: number,
  fn: (trip: number, run: number, part: number) => void,
) {
  const r = shift[view];
  const { t0 } = shift.trips;
  const end = view === "best" ? shift.trips.bestT1 : shift.trips.t1;
  for (let k = 0; k < t0.length; k++) {
    if (t0[k] > t || end[k] <= t) continue;
    const i = currentRun(r, k, t);
    if (i >= r.tour[k + 1]) continue;
    const a = r.t0[i];
    fn(k, i, t <= a ? 0 : (t - a) / (r.t1[i] - a));
  }
}

function cutLines(input: AuditInput) {
  const { layout, stops } = input;
  const ys = layout.crossAisles;
  const count = layout.aisles + ys.length;
  const perAisle: Set<number>[] = Array.from({ length: layout.aisles }, () => new Set(ys));
  for (const code in stops) perAisle[stops[code].aisle]?.add(stops[code].y);

  const pos: number[] = [];
  const first = new Int32Array(count + 1);
  const cutOf: Map<number, number>[] = [];
  for (let a = 0; a < layout.aisles; a++) {
    first[a] = pos.length;
    const m = new Map<number, number>();
    for (const y of [...perAisle[a]].sort((p, q) => p - q)) {
      m.set(y, pos.length);
      pos.push(y);
    }
    cutOf.push(m);
  }
  for (let c = 0; c < ys.length; c++) {
    first[layout.aisles + c] = pos.length;
    for (let a = 0; a < layout.aisles; a++) pos.push(a * layout.aislePitch);
  }
  first[count] = pos.length;
  return { lines: { count, aisles: layout.aisles, pos: Float64Array.from(pos), first }, cutOf };
}

/** Everything the drawing needs, precomputed once per audit. Pure, no DOM. */
export function buildShift(input: AuditInput, result: AuditResult): Shift {
  const { layout, picks, tours, stops } = input;
  const { lines, cutOf } = cutLines(input);
  const { pos, first } = lines;
  const depot = depotStop(layout);
  const nT = tours.length;

  const W = new RunList();
  const B = new RunList();
  const tr0 = new Float64Array(nT);
  const tr1 = new Float64Array(nT);
  const trB1 = new Float64Array(nT);
  const traffic = {
    walked: new Array<number>(layout.aisles).fill(0),
    best: new Array<number>(layout.aisles).fill(0),
  };
  const need = new Int32Array(pos.length);
  const seen = new Int32Array(pos.length);

  // One route as straight runs, before it has times. Reused between trips.
  const rl: number[] = [];
  const ra: number[] = [];
  const rb: number[] = [];
  const rleg: number[] = [];
  const legLen: number[] = [];

  function lay(at: Stop[], order: number[] | null, entered: number[]): number {
    rl.length = ra.length = rb.length = rleg.length = legLen.length = 0;
    let prev = depot;
    let total = 0;
    let inside = -1;
    const n = at.length;
    const along = (a: number, p: number, q: number, leg: number) => {
      if (p === q) return;
      rl.push(a);
      ra.push(p);
      rb.push(q);
      rleg.push(leg);
      if (inside !== a) {
        entered[a]++;
        inside = a;
      }
    };
    for (let i = 0; i <= n; i++) {
      const s = i === n ? depot : at[order ? order[i] : i];
      const p = cutOf[prev.aisle].get(prev.y)!;
      const q = cutOf[s.aisle].get(s.y)!;
      const before = rl.length;
      if (prev.aisle === s.aisle) along(s.aisle, p, q, i);
      else {
        const c = bestCross(layout, prev, s);
        const y = layout.crossAisles[c];
        along(prev.aisle, p, cutOf[prev.aisle].get(y)!, i);
        const line = layout.aisles + c;
        rl.push(line);
        ra.push(first[line] + prev.aisle);
        rb.push(first[line] + s.aisle);
        rleg.push(i);
        inside = -1;
        along(s.aisle, cutOf[s.aisle].get(y)!, q, i);
      }
      let d = 0;
      for (let j = before; j < rl.length; j++) d += Math.abs(pos[rb[j]] - pos[ra[j]]);
      legLen.push(d);
      total += d;
      prev = s;
    }
    return total;
  }

  const wScale = new Float64Array(nT);
  const rScale = new Float64Array(nT);
  const sum = { walked: 0, best: 0 };

  for (let k = 0; k < nT; k++) {
    const tour = tours[k];
    const res = result.tours[k];
    const at = tour.picks.map((p) => stops[picks[p].loc]);
    sum.walked += res.walked;
    sum.best += res.best;

    // How often the best route needs each cell. Its runs get times further down.
    const bestLen = lay(at, res.bestOrder, traffic.best);
    const bl = rl.slice();
    const ba = ra.slice();
    const bb = rb.slice();
    const bleg = rleg.slice();
    for (let j = 0; j < bl.length; j++) {
      const hi = Math.max(ba[j], bb[j]);
      for (let c = Math.min(ba[j], bb[j]); c < hi; c++) need[c]++;
    }

    const len = lay(at, null, traffic.walked);
    let redLen = 0;
    const firstPick = at.length ? picks[tour.picks[0]].t : tour.start;
    let here = firstPick - Math.min(legLen[0] / SPEED, MAX_LEAD);
    tr0[k] = here;
    let j = 0;
    for (let i = 0; i <= at.length; i++) {
      // Arrive on time; wait at the earlier stop when there is time to spare.
      let start = here;
      let arrive: number;
      if (i < at.length) {
        arrive = Math.max(here, picks[tour.picks[i]].t);
        if (i > 0) start = Math.max(here, arrive - legLen[i] / SPEED);
      } else arrive = here + legLen[i] / SPEED;
      const pace = legLen[i] > 0 ? (arrive - start) / legLen[i] : 0;
      let done = 0;
      for (; j < rl.length && rleg[j] === i; j++) {
        // Split the run where it changes between needed and not needed.
        const dir = rb[j] > ra[j] ? 1 : -1;
        let from = ra[j];
        let kind = -1;
        for (let c = ra[j]; ; c += dir) {
          let now = -1;
          if (c !== rb[j]) {
            const cell = dir > 0 ? c : c - 1;
            now = ++seen[cell] > need[cell] ? 1 : 0;
          }
          if (now !== kind) {
            if (kind >= 0) {
              const d = Math.abs(pos[c] - pos[from]);
              W.add(rl[j], from, c, start + done * pace, start + (done + d) * pace, kind, i);
              done += d;
              if (kind) redLen += d;
              from = c;
            }
            kind = now;
          }
          if (c === rb[j]) break;
        }
      }
      here = arrive;
    }
    W.endTour();
    tr1[k] = here;

    // The best route leaves at the same moment and keeps an even pace.
    const dur = len > 0 ? ((here - tr0[k]) * bestLen) / len : 0;
    const pace = bestLen > 0 ? dur / bestLen : 0;
    let d = 0;
    for (let i = 0; i < bl.length; i++) {
      const l = Math.abs(pos[bb[i]] - pos[ba[i]]);
      B.add(bl[i], ba[i], bb[i], tr0[k] + d * pace, tr0[k] + (d + l) * pace, 0, bleg[i]);
      d += l;
    }
    B.endTour();
    trB1[k] = bl.length ? B.t1[B.t1.length - 1] : tr0[k];

    wScale[k] = len > 0 ? res.walked / len : 0;
    const share = redLen > 0 ? Math.min(1, Math.max(0, (res.walked - res.best) / redLen)) : 0;
    rScale[k] = Math.round(share * 2 ** 32) / 2 ** 32;

    for (let i = 0; i < bl.length; i++) need.fill(0, Math.min(ba[i], bb[i]), Math.max(ba[i], bb[i]));
    for (let i = 0; i < rl.length; i++) seen.fill(0, Math.min(ra[i], rb[i]), Math.max(ra[i], rb[i]));
  }

  const walked = W.done();
  const best = B.done();

  // Running totals in the order runs finish, in the audit's own metres.
  const mW = new Float64Array(walked.n);
  const mR = new Float64Array(walked.n);
  for (let k = 0; k < nT; k++) {
    for (let i = walked.tour[k]; i < walked.tour[k + 1]; i++) {
      const l = runLength(lines, walked, i);
      mW[i] = l * wScale[k];
      walked.waste[i] = walked.red[i] ? rScale[k] : 0;
      mR[i] = l * walked.waste[i];
    }
  }
  const cumW = new Float64Array(walked.n + 1);
  const cumR = new Float64Array(walked.n + 1);
  for (let i = 0; i < walked.n; i++) {
    cumW[i + 1] = cumW[i] + mW[walked.byEnd[i]];
    cumR[i + 1] = cumR[i] + mR[walked.byEnd[i]];
  }

  let s0 = Infinity;
  let s1 = -Infinity;
  for (let k = 0; k < nT; k++) {
    s0 = Math.min(s0, tr0[k]);
    s1 = Math.max(s1, tr1[k], trB1[k], W.t1[W.tour[k + 1] - 1] ?? -Infinity);
  }
  if (!nT) s0 = s1 = 0;

  const idle: [number, number][] = [];
  let busy = s0;
  for (const k of sortedIndex(tr0)) {
    if (tr0[k] - busy > IDLE_MIN) idle.push([busy, tr0[k]]);
    busy = Math.max(busy, tr1[k]);
  }

  const perLine = (r: Runs, of: (i: number) => number) => {
    const m = new Array<number>(lines.count).fill(0);
    for (let i = 0; i < r.n; i++) m[r.line[i]] += runLength(lines, r, i) * of(i);
    return m;
  };
  const byLine = { walked: perLine(walked, () => 1), best: perLine(best, () => 1), extra: perLine(walked, (i) => walked.waste[i]) };
  const part = (from: number, to: number): LineMetres => ({
    walked: byLine.walked.slice(from, to),
    best: byLine.best.slice(from, to),
    extra: byLine.extra.slice(from, to),
  });

  const visits = new Map<number, { aisle: number; y: number; picks: number }>();
  for (const { picks: list } of tours) {
    for (const i of list) {
      const { aisle, y } = stops[picks[i].loc];
      const cut = cutOf[aisle].get(y)!;
      const seen = visits.get(cut);
      if (seen) seen.picks++;
      else visits.set(cut, { aisle, y, picks: 1 });
    }
  }

  const shift: Shift = {
    layout,
    span: [s0, s1],
    lines,
    walked,
    best,
    trips: { t0: tr0, t1: tr1, bestT1: trB1 },
    idle,
    aisleTraffic: traffic,
    aisleMetres: part(0, layout.aisles),
    crossMetres: part(layout.aisles, lines.count),
    visits: [...visits.values()],
    totals: { walked: sum.walked, best: sum.best, trips: nT },
    tourStops: (k) => tours[k].picks.map((p) => stops[picks[p].loc]),
    bestOrder: (k) => result.tours[k].bestOrder,
    metresAt(t) {
      const at = Math.min(Math.max(t, s0), s1);
      const f = finishedAt(walked, at);
      let w = cumW[f];
      let r = cumR[f];
      eachActive(shift, "walked", at, (_k, i, part) => {
        w += mW[i] * part;
        r += mR[i] * part;
      });
      return { walked: w, best: w - r, wasted: r };
    },
  };
  return shift;
}
