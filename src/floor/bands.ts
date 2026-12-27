import type { Projection } from "./project";
import type { Shift } from "./shift";
import { cellTally, type CellCounts } from "./tally";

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

interface Knot {
  /** Place along the line, metres, and what the band measures there. */
  at: number;
  width: number;
  red: number;
}

/** One unbroken band: its outline as corner points on the canvas, [x, y, x, y, ...]. */
export interface Band {
  line: number;
  ink: number[];
  red: number[];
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

  /** Outlines at time t. `mix` goes from the walked view (0) to the best order (1); in between, widths are in between. */
  at(t: number, mix: number, p: Projection): Band[] {
    const { lines, layout } = this.shift;
    const { pos, first, aisles, count } = lines;
    const scale = this.scale(p);
    const from = mix < 1 ? this.counts.walked(t) : null;
    const to = mix > 0 ? this.counts.best(t) : null;

    const size = pos.length;
    const width = new Float64Array(size);
    const red = new Float64Array(size);
    for (let l = 0; l < count; l++) {
      const room = l < aisles ? scale.aisle : scale.cross;
      for (let i = first[l]; i + 1 < first[l + 1]; i++) {
        for (const [c, part] of [[from, 1 - mix], [to, mix]] as const) {
          if (!c) continue;
          const b = bandWidth(c.needed[i], c.waste[i], scale, room);
          width[i] += b.width * part;
          red[i] += b.red * part;
        }
      }
    }

    for (let l = 0; l < aisles; l++) {
      ease(width, first[l], first[l + 1] - 1);
      ease(red, first[l], first[l + 1] - 1);
    }

    // At a corner the cross aisle reaches out to cover the full width of the aisle that turns into it.
    // Aisles stop on its centre line, underneath it.
    const reach = (l: number, at: number) => {
      if (l < aisles) return 0;
      const a = Math.round(at / layout.aislePitch);
      const y = layout.crossAisles[l - aisles];
      let w = 0;
      for (let i = first[a]; i + 1 < first[a + 1]; i++) if (pos[i] === y || pos[i + 1] === y) w = Math.max(w, width[i]);
      return ((w / 2) * layout.aislePitch) / p.pitch;
    };

    const out: Band[] = [];
    for (let l = 0; l < count; l++) {
      const last = first[l + 1] - 1;
      for (let i = first[l]; i < last; i++) {
        if (width[i] === 0) continue;
        let end = i;
        while (end + 1 < last && width[end + 1] > 0) end++;
        const knots: Knot[] = [];
        const add = (at: number, j: number) => knots.push({ at, width: width[j], red: red[j] });
        add(pos[i] - reach(l, pos[i]), i);
        for (let j = i; j < end; j++) {
          const h = Math.min(TAPER, (pos[j + 1] - pos[j]) / 2, (pos[j + 2] - pos[j + 1]) / 2);
          add(pos[j + 1] - h, j);
          add(pos[j + 1] + h, j + 1);
        }
        add(pos[end + 1] + reach(l, pos[end + 1]), end);
        out.push(this.outline(l, knots, p));
        i = end;
      }
    }
    return out;
  }

  private outline(l: number, knots: Knot[], p: Projection): Band {
    const { layout, lines } = this.shift;
    const aisle = l < lines.aisles;
    // Red keeps to the right-hand side of aisles and to the outer side of cross
    // aisles, away from the racks, so aisles run into the ink of the trunk.
    const side = aisle ? 1 : l === lines.aisles ? -1 : 1;
    const spot = (at: number, off: number): [number, number] => {
      if (aisle) {
        const u = l * layout.aislePitch;
        return p.turned ? [p.x(u, at), p.y(u, at) + off] : [p.x(u, at) + off, p.y(u, at)];
      }
      const v = layout.crossAisles[l - lines.aisles];
      return p.turned ? [p.x(at, v) + off, p.y(at, v)] : [p.x(at, v), p.y(at, v) - off];
    };
    const shape = (a: (k: Knot) => number, b: (k: Knot) => number) => {
      const pts: number[] = [];
      for (const k of knots) pts.push(...spot(k.at, a(k) * side));
      for (let i = knots.length - 1; i >= 0; i--) pts.push(...spot(knots[i].at, b(knots[i]) * side));
      return pts;
    };
    // The ink goes half a pixel under the red so no floor shows through the join.
    return {
      line: l,
      ink: shape((k) => -k.width / 2, (k) => k.width / 2 - k.red + Math.min(0.5, k.red)),
      red: knots.some((k) => k.red > 0) ? shape((k) => k.width / 2 - k.red, (k) => k.width / 2) : [],
    };
  }
}
