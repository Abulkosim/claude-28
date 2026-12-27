import type { Projection } from "./project";
import type { Shift } from "./shift";
import { cellTally, metresOf, type CellCounts } from "./tally";

/**
 * The shift as a flow map laid on the plan, after Minard: every stretch of
 * walkway carries one flat band. Its width is the traffic there, and the red
 * part of the width is the share of that traffic that was wasted. Over the whole
 * map the red metres add up to walked minus best.
 *
 * Width is count^power. Straight proportion (1) would leave most aisles a
 * hairline beside the front cross aisle, which carries many times more. At
 * 0.65 four times the traffic is about two and a half times the width. With
 * many aisles even that leaves them a pixel wide, so the power goes down, no
 * further than 0.45, until the busiest aisle fills half its walkway.
 */
const POWER: [number, number] = [0.45, 0.65];
/** Bands never take more than this share of a walkway. */
const FILL = 0.9;
/** A change in width is spread over at most this far either side of the place where it happens. */
const TAPER = 1.5; // metres

/** Device pixels per count^power, one scale for the whole drawing, and the widest a band may be. */
export interface Scale {
  power: number;
  k: number;
  aisle: number;
  cross: number;
}

/** Width of a band and of the red inside it, device pixels. */
export function bandWidth(needed: number, waste: number, scale: Scale, room: number): { width: number; red: number } {
  const count = needed + waste;
  if (count === 0) return { width: 0, red: 0 };
  const width = Math.min(room, Math.max(1, scale.k * count ** scale.power));
  return { width, red: (width * waste) / count };
}

/**
 * How a band is drawn: ink, a hair of floor, then red, device pixels.
 *
 * On a band with room for it, red below MIN_RED reads as a coloured fringe on
 * the ink, so there it is never thinner than that: a legibility floor, which
 * draws small shares a little too wide. That is settled for a stretch between
 * two cross aisles as a whole, or red would come and go along one aisle; a
 * stretch that is below SEEN everywhere shows none.
 *
 * On a band narrower than ROOMY the floor and the gap would take over, and the
 * picture would look worse than the number. Those get the true share, no gap,
 * and no red at all below THIN. Nowhere is red wider than its true share or
 * MOST of the band, whichever is more.
 */
const SEEN = 0.3; // CSS pixels, like the next four
const MIN_RED = 1.5;
const GAP = 1;
const ROOMY = 6;
const THIN = 0.5;
const MOST = 0.3; // of the band's width

export interface Parts {
  ink: number;
  gap: number;
  red: number;
}

/** `seen`: whether the stretch this cell is part of has red worth showing. */
export function bandParts(width: number, red: number, dpr: number, room: number, seen: boolean): Parts {
  if (width < ROOMY * dpr) return red < THIN * dpr ? { ink: width, gap: 0, red: 0 } : { ink: width - red, gap: 0, red };
  if (!seen || red <= 0) return { ink: width, gap: 0, red: 0 };
  const gap = GAP * dpr;
  const wide = Math.max(red, Math.min(MIN_RED * dpr, MOST * width));
  const ink = width - red;
  // A full walkway has no room for the extras. Both colours give way alike.
  const fit = Math.min(1, (room - gap) / (ink + wide));
  return { ink: ink * fit, gap, red: wide * fit };
}

interface Knot extends Parts {
  /** Place along the line, metres, and what the band measures there. */
  at: number;
  /** Where the ink starts, from the middle of the walkway. */
  left: number;
}

/** One unbroken band: its outlines as corner points on the canvas, [x, y, x, y, ...]. */
export interface Band {
  line: number;
  /** The hair of floor between ink and red. */
  bed: number[];
  ink: number[];
  red: number[];
}

/** The band as it was walked, for behind the best order: its edge, and the same a CSS pixel smaller. */
export interface Ghost {
  outer: number[];
  inner: number[];
}

/**
 * Round off the steps between neighbouring cells of one aisle, so people
 * turning back one by one read as a taper. Drawing only. Twice a 1-2-1
 * average, which leaves the ends of a band where they are and moves no width
 * further than two stops.
 */
function ease(v: Float64Array, from: number, to: number) {
  for (let pass = 0; pass < 2; pass++) {
    let before = 0;
    for (let i = from; i < to; i++) {
      const now = v[i];
      if (now > 0) {
        const a = before || now;
        const b = (i + 1 < to && v[i + 1]) || now;
        v[i] = (a + 2 * now + b) / 4;
      }
      before = now;
    }
  }
}

export class Bands {
  private readonly counts: { walked: (t: number) => CellCounts; best: (t: number) => CellCounts };
  /** Final counts per cell in the walked view, sorted, for aisles and for cross aisles. */
  private readonly busiest: { aisle: number; cross: number };

  constructor(private readonly shift: Shift) {
    this.counts = { walked: cellTally(shift, "walked"), best: cellTally(shift, "best") };
    const { needed, waste } = this.counts.walked(Infinity);
    const { first, aisles, count } = shift.lines;
    // The scale fits all but the busiest 2% of cells; those few are drawn as wide as the walkway allows.
    const top = (from: number, to: number) => {
      const all: number[] = [];
      for (let l = from; l < to; l++) {
        for (let i = first[l]; i + 1 < first[l + 1]; i++) if (needed[i] + waste[i]) all.push(needed[i] + waste[i]);
      }
      all.sort((a, b) => a - b);
      return all[Math.floor((all.length - 1) * 0.98)] ?? 1;
    };
    this.busiest = { aisle: top(0, aisles), cross: top(aisles, count) };
  }

  /** The same for both views and for every moment, so widths can be compared. */
  scale(p: Projection): Scale {
    const aisle = p.aisle * FILL;
    const cross = p.cross * FILL;
    const { busiest } = this;
    const fit = Math.log(cross / (aisle / 2)) / Math.log(busiest.cross / busiest.aisle);
    const power = busiest.cross > busiest.aisle ? Math.min(POWER[1], Math.max(POWER[0], fit)) : POWER[1];
    return {
      power,
      aisle,
      cross,
      k: Math.min(aisle / busiest.aisle ** power, cross / busiest.cross ** power),
    };
  }

  /** Width of every cell's band and of the red in it, eased along the aisles. */
  private profile(c: CellCounts, scale: Scale) {
    const { first, aisles, count, pos } = this.shift.lines;
    const width = new Float64Array(pos.length);
    const red = new Float64Array(pos.length);
    for (let l = 0; l < count; l++) {
      const room = l < aisles ? scale.aisle : scale.cross;
      for (let i = first[l]; i + 1 < first[l + 1]; i++) {
        const b = bandWidth(c.needed[i], c.waste[i], scale, room);
        width[i] = b.width;
        red[i] = b.red;
      }
      if (l >= aisles) continue;
      ease(width, first[l], first[l + 1] - 1);
      ease(red, first[l], first[l + 1] - 1);
    }
    return { width, red };
  }

  /**
   * What the read-outs say: metres on each line by time t, and the wasted ones,
   * from the same counts the bands are drawn from. Null, or the end, is the whole shift.
   */
  metres(view: "walked" | "best", t: number | null) {
    const { aisles } = this.shift.lines;
    const { metres, wasted } = metresOf(this.shift.lines, this.counts[view](t ?? Infinity));
    const part = (from: number, to?: number) => ({ metres: metres.slice(from, to), wasted: wasted.slice(from, to) });
    return { aisle: part(0, aisles), cross: part(aisles) };
  }

  /** What every cell's band is made of. */
  private parts(c: CellCounts, p: Projection) {
    const { lines, layout } = this.shift;
    const { first, aisles, count, pos } = lines;
    const scale = this.scale(p);
    const { width, red } = this.profile(c, scale);
    const out = { ink: new Float64Array(pos.length), gap: new Float64Array(pos.length), red: new Float64Array(pos.length) };
    for (let l = 0; l < count; l++) {
      const room = l < aisles ? scale.aisle : scale.cross;
      const end = first[l + 1] - 1;
      for (let i = first[l]; i < end; ) {
        // A stretch is what lies between two cross aisles.
        let j = i;
        let most = 0;
        do most = Math.max(most, red[j++]);
        while (j < end && !(l < aisles && layout.crossAisles.includes(pos[j])));
        const shown = most >= SEEN * p.dpr;
        for (; i < j; i++) {
          if (width[i] === 0) continue;
          const b = bandParts(width[i], red[i], p.dpr, room, shown);
          out.ink[i] = b.ink;
          out.gap[i] = b.gap;
          out.red[i] = b.red;
        }
      }
    }
    return { ...out, total: out.ink.map((v, i) => v + out.gap[i] + out.red[i]) };
  }

  /** Outlines at time t. `mix` goes from the walked view (0) to the best order (1); in between, widths are in between. */
  at(t: number, mix: number, p: Projection): Band[] {
    const walked = this.parts(this.counts.walked(t), p);
    const best = mix > 0 ? this.parts(this.counts.best(t), p) : walked;
    const blend = (a: Float64Array, b: Float64Array) => (mix > 0 ? a.map((v, i) => v + (b[i] - v) * mix) : a);
    const ink = blend(walked.ink, best.ink);
    const gap = blend(walked.gap, best.gap);
    const red = blend(walked.red, best.red);
    // The best order's band starts where the walked one does, so everything saved is on the side where the red was.
    const left = walked.total.map((w, i) => -(w + (Math.max(w, best.total[i]) - w) * mix) / 2);
    const right = left.map((v, i) => v + ink[i] + gap[i] + red[i]);
    return this.trace(left, right, p).map(({ line, knots }) => {
      const ks = knots.map(({ at, cell }): Knot => ({ at, left: left[cell], ink: ink[cell], gap: gap[cell], red: red[cell] }));
      const shape = (a: (k: Knot) => number, b: (k: Knot) => number) => this.shape(line, ks, a, b, p);
      const inkEnd = (k: Knot) => k.left + k.ink;
      const redStart = (k: Knot) => inkEnd(k) + k.gap;
      const hasRed = ks.some((k) => k.red > 0);
      return {
        line,
        // Without a gap the ink goes half a pixel under the red, so no floor shows through the join.
        ink: shape((k) => k.left, (k) => inkEnd(k) + Math.min(k.red, Math.max(0, 0.5 - k.gap))),
        // Tucked half a pixel under both, and nowhere else, so it never shows as a seam.
        bed: hasRed ? shape((k) => inkEnd(k) - Math.min(0.5, k.gap), (k) => redStart(k) + Math.min(0.5, k.gap)) : [],
        red: hasRed ? shape(redStart, (k) => redStart(k) + k.red) : [],
      };
    });
  }

  /** The edge of what `at(t, 0)` draws. In the best order the emptied strip inside it is where the red was, at the same width. */
  ghosts(t: number, p: Projection): Ghost[] {
    const { total } = this.parts(this.counts.walked(t), p);
    const px = p.dpr;
    const right = total.map((v) => v / 2);
    return this.trace(right.map((v) => -v), right, p).map(({ line, knots }) => {
      const half = (k: { cell: number }) => right[k.cell];
      const inset = (k: { cell: number }) => Math.max(0, half(k) - px);
      const short = knots.map((k) => ({ ...k }));
      if (line >= this.shift.lines.aisles) {
        const m = (px * this.shift.layout.aislePitch) / p.pitch;
        short[0].at += m;
        short[short.length - 1].at -= m;
      }
      return {
        outer: this.shape(line, knots, (k) => -half(k), half, p),
        inner: this.shape(line, short, (k) => -inset(k), inset, p),
      };
    });
  }

  /** Unbroken stretches of the lines, as places where the measures of a given cell apply. `left` and `right` are the band's edges. */
  private trace(left: Float64Array, right: Float64Array, p: Projection): { line: number; knots: { at: number; cell: number }[] }[] {
    const { lines, layout } = this.shift;
    const { pos, first, aisles, count } = lines;
    // At a corner the cross aisle reaches out to cover the full width of the aisle that turns into it.
    // Aisles stop on its centre line, underneath it.
    const width = right.map((v, i) => v - left[i]);
    const reach = (l: number, at: number, side: 1 | -1) => {
      if (l < aisles) return 0;
      const a = Math.round(at / layout.aislePitch);
      const y = layout.crossAisles[l - aisles];
      let w = 0;
      for (let i = first[a]; i + 1 < first[a + 1]; i++) if (pos[i] === y || pos[i + 1] === y) w = Math.max(w, side < 0 ? -left[i] : right[i]);
      return (w * layout.aislePitch) / p.pitch;
    };
    const out: { line: number; knots: { at: number; cell: number }[] }[] = [];
    for (let l = 0; l < count; l++) {
      const last = first[l + 1] - 1;
      for (let i = first[l]; i < last; i++) {
        if (width[i] === 0) continue;
        let end = i;
        while (end + 1 < last && width[end + 1] > 0) end++;
        const knots = [{ at: pos[i] - reach(l, pos[i], -1), cell: i }];
        for (let j = i; j < end; j++) {
          const h = Math.min(TAPER, (pos[j + 1] - pos[j]) / 2, (pos[j + 2] - pos[j + 1]) / 2);
          knots.push({ at: pos[j + 1] - h, cell: j }, { at: pos[j + 1] + h, cell: j + 1 });
        }
        knots.push({ at: pos[end + 1] + reach(l, pos[end + 1], 1), cell: end });
        out.push({ line: l, knots });
        i = end;
      }
    }
    return out;
  }

  /** A closed outline between two offsets from the middle of line l. */
  private shape<K extends { at: number }>(l: number, knots: K[], a: (k: K) => number, b: (k: K) => number, p: Projection) {
    const { layout, lines } = this.shift;
    const aisle = l < lines.aisles;
    // Red keeps to the right-hand side of aisles and to the outer side of cross
    // aisles, away from the racks, so aisles run into the ink of the trunk.
    const side = aisle ? 1 : l === lines.aisles ? -1 : 1;
    const u = l * layout.aislePitch;
    const v = layout.crossAisles[l - lines.aisles];
    const pts: number[] = [];
    const add = (at: number, off: number) => {
      if (aisle) p.turned ? pts.push(p.x(u, at), p.y(u, at) + off) : pts.push(p.x(u, at) + off, p.y(u, at));
      else p.turned ? pts.push(p.x(at, v) + off, p.y(at, v)) : pts.push(p.x(at, v), p.y(at, v) - off);
    };
    for (const k of knots) add(k.at, a(k) * side);
    for (let i = knots.length - 1; i >= 0; i--) add(knots[i].at, b(knots[i]) * side);
    return pts;
  }
}
