import type { Layout, Stop } from "../types";

/*
 * The length of the shortest route in a warehouse of several blocks, by the same
 * kind of sweep as ratliffRosenthal.ts (K. J. Roodbergen and R. de Koster,
 * "Routing order pickers in a warehouse with a middle aisle", European Journal of
 * Operational Research 133(1), 2001, do it by hand for two blocks).
 *
 * With one block an aisle meets the rest of the route at two ends. Here it is at
 * every cross aisle, so there are more ways the part already built can look: each
 * crossing is untouched, even or odd, and the touched ones fall into connected
 * pieces. Listing those by hand invites mistakes, so the list and the steps
 * between them are generated once for each number of cross aisles.
 *
 * It gives the length and not the order. Held-Karp gives the same length for few
 * stops, and that is what the tests hold it to. At 12 stops on two blocks it is
 * fifty times slower.
 */

/** The states grow fivefold with each cross aisle: 24, 112, 568, 3032. Above this many the sweep takes milliseconds. */
export const SWEEP_MAX_CROSS = 5;

/** Each crossing as [edges, piece]: 0 untouched, 1 odd, 2 even; piece 0 when untouched. */
type State = [number, number][];

/**
 * What a walk through one block of an aisle can cost. Partial walks go in and out
 * again: from the front end, from the back end, or from both, leaving the largest
 * gap. When an end is already on the route, two or all of these come to the same
 * thing and only the cheapest matters.
 */
const NONE = 0;
const THROUGH = 1;
const TWICE = 2;
const FRONT = 3;
const BACK = 4;
const GAP = 5;
const BACK_OR_GAP = 6;
const FRONT_OR_GAP = 7;
const ANY_PARTIAL = 8;
const COSTS = 9;

/** Steps between states, side by side: from[k] to to[k] at a cost looked up by what[k]. */
interface Moves {
  from: Uint16Array;
  to: Uint16Array;
  what: Uint8Array;
}

interface Steps {
  count: number;
  /** By block: the steps when it has a stop, and when it has none. */
  visit: Moves[];
  pass: Moves[];
  /** To the next aisle. `what` is the number of cross-aisle edges walked. */
  across: Moves;
  /** 1 when a route may end here: no odd crossing, one piece. */
  done: Uint8Array;
}
const known: Steps[] = [];

/** A list of steps being put together. */
class MoveList {
  from: number[] = [];
  to: number[] = [];
  what: number[] = [];
  add(from: number, to: number, what: number): void {
    this.from.push(from);
    this.to.push(to);
    this.what.push(what);
  }
  packed(): Moves {
    return { from: Uint16Array.from(this.from), to: Uint16Array.from(this.to), what: Uint8Array.from(this.what) };
  }
}

function stepsFor(cross: number): Steps {
  if (known[cross]) return known[cross];
  const ids = new Map<string, number>();
  const states: State[] = [];
  const idOf = (state: State): number => {
    // Number the pieces in the order they appear, so that equal states look equal.
    const names = new Map<number, number>();
    const tidy = state.map(([edges, piece]): [number, number] => {
      if (edges === 0) return [0, 0];
      if (!names.has(piece)) names.set(piece, names.size + 1);
      return [edges, names.get(piece)!];
    });
    const key = tidy.join("|");
    let id = ids.get(key);
    if (id === undefined) {
      ids.set(key, (id = states.length));
      states.push(tidy);
    }
    return id;
  };
  const touched = (state: State, at: number, odd: boolean): State =>
    state.map((c, i): [number, number] => (i !== at ? c : c[0] === 0 ? [odd ? 1 : 2, 100 + at] : [odd ? 3 - c[0] : c[0], c[1]]));
  const joined = (state: State, a: number, b: number): State =>
    state.map(([edges, piece]): [number, number] => [edges, piece === state[a][1] ? state[b][1] : piece]);

  idOf(Array.from({ length: cross }, (): [number, number] => [0, 0]));
  const visit = Array.from({ length: cross - 1 }, () => new MoveList());
  const pass = Array.from({ length: cross - 1 }, () => new MoveList());
  const across = new MoveList();
  const done: number[] = [];
  // `states` grows while this runs, until no step leads anywhere new.
  for (let s = 0; s < states.length; s++) {
    const state = states[s];
    for (let b = 0; b < cross - 1; b++) {
      const both = (odd: boolean): State => touched(touched(state, b, odd), b + 1, odd);
      const through = idOf(joined(both(true), b, b + 1));
      visit[b].add(s, through, THROUGH);
      pass[b].add(s, through, THROUGH);
      pass[b].add(s, s, NONE);
      const front = state[b][0] > 0;
      const back = state[b + 1][0] > 0;
      if (front && back) visit[b].add(s, s, ANY_PARTIAL);
      else {
        visit[b].add(s, idOf(touched(state, b, false)), back ? FRONT_OR_GAP : FRONT);
        visit[b].add(s, idOf(touched(state, b + 1, false)), front ? BACK_OR_GAP : BACK);
        if (!front && !back) visit[b].add(s, idOf(both(false)), GAP);
      }
      // Through and back only pays when it ties two pieces together.
      if (!front || !back || state[b][1] !== state[b + 1][1]) {
        const twice = idOf(joined(both(false), b, b + 1));
        visit[b].add(s, twice, TWICE);
        pass[b].add(s, twice, TWICE);
      }
    }
    const pieces = new Set(state.map((c) => c[1]).filter((p) => p > 0));
    done.push(pieces.size === 1 && state.every((c) => c[0] !== 1) ? 1 : 0);
    // Every crossing left behind must be even: an odd one is walked across once,
    // an even one twice or not at all. No piece may be left behind on its own.
    const even = state.flatMap((c, i) => (c[0] === 2 ? [i] : []));
    for (let pick = 0; pick < 1 << even.length; pick++) {
      const next = state.map((c, i): [number, number] => (c[0] === 2 && !(pick & (1 << even.indexOf(i))) ? [0, 0] : c));
      if (pieces.size === 0 || new Set(next.map((c) => c[1]).filter((p) => p > 0)).size < pieces.size) continue;
      across.add(s, idOf(next), next.reduce((n, c) => n + c[0], 0));
    }
  }
  return (known[cross] = {
    count: states.length,
    visit: visit.map((m) => m.packed()),
    pass: pass.map((m) => m.packed()),
    across: across.packed(),
    done: Uint8Array.from(done),
  });
}

/** Whether sweepLength covers this trip: 2 blocks or more, not too many, every stop between front and back. */
export function canSweep(layout: Layout, stops: Stop[]): boolean {
  const ys = layout.crossAisles;
  if (ys.length < 3 || ys.length > SWEEP_MAX_CROSS) return false;
  for (const s of stops) if (s.y < ys[0] || s.y > ys[ys.length - 1]) return false;
  return true;
}

// Scratch for the cost of each state, reused between calls.
let cost = new Float64Array(0);
let next = new Float64Array(0);
/** By the kind of walk inside a block, or by the number of edges between two aisles: up to two on every cross aisle. */
const price = new Float64Array(Math.max(COSTS, 2 * SWEEP_MAX_CROSS + 1));

/** Length of the shortest route. Exact for any number of stops. */
export function sweepLength(layout: Layout, stops: Stop[]): number {
  if (stops.length === 0) return 0;
  const ys = layout.crossAisles;
  const blocks = ys.length - 1;
  const steps = stepsFor(ys.length);
  if (cost.length < steps.count) {
    cost = new Float64Array(steps.count);
    next = new Float64Array(steps.count);
  }
  // The depot is one more stop, at the front end of its aisle.
  const all = [...stops, { aisle: layout.depotAisle, y: ys[0] }].sort((a, b) => a.aisle - b.aisle || a.y - b.y);

  cost.fill(Infinity, 0, steps.count);
  cost[0] = 0;
  for (let i = 0; i < all.length; ) {
    const aisle = all[i].aisle;
    if (i > 0) {
      const width = (aisle - all[i - 1].aisle) * layout.aislePitch;
      for (let edges = 0; edges <= 2 * ys.length; edges++) price[edges] = edges * width;
      step(steps.count, steps.across);
    }
    for (let b = 0; b < blocks; b++) {
      // A stop on a cross aisle goes with the block behind it. Coming from that end costs nothing.
      const first = i;
      let gap = 0;
      while (i < all.length && all[i].aisle === aisle && (b === blocks - 1 || all[i].y < ys[b + 1])) {
        if (i > first) gap = Math.max(gap, all[i].y - all[i - 1].y);
        i++;
      }
      const deep = ys[b + 1] - ys[b];
      price[NONE] = 0;
      price[THROUGH] = deep;
      price[TWICE] = 2 * deep;
      if (i > first) {
        const front = 2 * (all[i - 1].y - ys[b]);
        const back = 2 * (ys[b + 1] - all[first].y);
        const both = 2 * (deep - gap);
        price[FRONT] = front;
        price[BACK] = back;
        price[GAP] = both;
        price[BACK_OR_GAP] = Math.min(back, both);
        price[FRONT_OR_GAP] = Math.min(front, both);
        price[ANY_PARTIAL] = Math.min(front, back, both);
      }
      step(steps.count, i > first ? steps.visit[b] : steps.pass[b]);
    }
  }
  let best = Infinity;
  for (let s = 0; s < steps.count; s++) if (steps.done[s] && cost[s] < best) best = cost[s];
  return best;
}

/** Take every step in the list at the current prices. */
function step(count: number, { from, to, what }: Moves): void {
  const was = cost;
  const now = next;
  now.fill(Infinity, 0, count);
  for (let k = 0; k < from.length; k++) {
    const v = was[from[k]] + price[what[k]];
    if (v < now[to[k]]) now[to[k]] = v;
  }
  cost = now;
  next = was;
}

/** For the tests: how many ways a part-built route can meet an aisle. */
export function stateCount(cross: number): number {
  return stepsFor(cross).count;
}
