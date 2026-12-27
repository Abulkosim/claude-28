import { eachActive, finishedAt, type Lines, type Runs, type Shift } from "./shift";

/**
 * Counts of how often each slot was walked, up to a moment.
 *
 * A run adds +1 at its first slot and -1 after its last, so it costs two
 * writes whatever its length, and undoing it costs the same. Moving the
 * cursor either way only touches the runs in between; even a jump across
 * 100,000 picks is a few milliseconds, so no snapshots are kept.
 */
export class Tally {
  /** Differences: [needed, waste]. A running sum gives the counts. A run is split between the two by its share of waste. */
  readonly diff: [Float64Array, Float64Array];
  private k = 0;

  constructor(
    size: number,
    private readonly runs: Runs,
    readonly lo: Int32Array,
    readonly hi: Int32Array,
  ) {
    this.diff = [new Float64Array(size + 1), new Float64Array(size + 1)];
  }

  /** Make the counts cover exactly the runs finished at t. */
  seek(t: number) {
    const { runs } = this;
    const target = finishedAt(runs, t);
    while (this.k < target) {
      const i = runs.byEnd[this.k++];
      this.count(i, 1);
    }
    while (this.k > target) {
      const i = runs.byEnd[--this.k];
      this.count(i, -1);
    }
  }

  private count(i: number, sign: number) {
    const { diff, lo, hi } = this;
    const waste = this.runs.waste[i] * sign;
    const needed = sign - waste;
    diff[0][lo[i]] += needed;
    diff[0][hi[i]] -= needed;
    if (waste === 0) return;
    diff[1][lo[i]] += waste;
    diff[1][hi[i]] -= waste;
  }
}

export interface CellCounts {
  /** How often the cell was walked is needed + waste. Waste is a fraction where part of an excess walk made up for a skipped one. */
  needed: Float64Array;
  waste: Float64Array;
}

/**
 * Times each cell (the stretch from cut i to cut i+1) is walked by time t.
 * Someone in the middle of a run has walked the cells already behind them.
 * The arrays are reused by the next call.
 */
export function cellTally(shift: Shift, view: "walked" | "best"): (t: number) => CellCounts {
  const r = shift[view];
  const { pos } = shift.lines;
  const lo = r.from.map((f, i) => Math.min(f, r.to[i]));
  const hi = r.from.map((f, i) => Math.max(f, r.to[i]));
  const tally = new Tally(pos.length, r, lo, hi);
  const out = { needed: new Float64Array(pos.length), waste: new Float64Array(pos.length) };
  return (t) => {
    tally.seek(t);
    [out.needed, out.waste].forEach((counts, kind) => {
      const d = tally.diff[kind];
      let c = 0;
      for (let i = 0; i < counts.length; i++) counts[i] = c += d[i];
    });
    eachActive(shift, view, t, (_k, i, part) => {
      const waste = r.waste[i];
      const pass = (cell: number) => {
        out.needed[cell] += 1 - waste;
        out.waste[cell] += waste;
      };
      const at = pos[r.from[i]] + (pos[r.to[i]] - pos[r.from[i]]) * part;
      if (r.to[i] > r.from[i]) for (let c = r.from[i]; c < r.to[i] && pos[c + 1] <= at; c++) pass(c);
      else for (let c = r.from[i]; c > r.to[i] && pos[c - 1] >= at; c--) pass(c - 1);
    });
    return out;
  };
}

/** Metres walked on every line, aisles first and then cross aisles, and the wasted ones of those, which are the red drawn there. */
export function metresOf(lines: Lines, { needed, waste }: CellCounts): { metres: number[]; wasted: number[] } {
  const { pos, first, count } = lines;
  const metres = new Array<number>(count).fill(0);
  const wasted = new Array<number>(count).fill(0);
  for (let l = 0; l < count; l++) {
    for (let i = first[l]; i + 1 < first[l + 1]; i++) {
      const d = pos[i + 1] - pos[i];
      metres[l] += (needed[i] + waste[i]) * d;
      wasted[l] += waste[i] * d;
    }
  }
  return { metres, wasted };
}
