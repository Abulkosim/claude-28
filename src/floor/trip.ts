import type { Projection } from "./project";
import { css, type Theme } from "./theme";
import type { Runs, Shift } from "./shift";
import type { Labels } from "./text";

type Ctx = CanvasRenderingContext2D;

/** A straight walk in one direction along one line, stops on the way included. */
interface Stroke {
  line: number;
  a: number;
  b: number;
  parts: { a: number; b: number; red: boolean }[];
  /** Place among the strokes that share this line. */
  slot: number;
}

interface Mark {
  /** Which stroke the stop is on, and where along it. */
  stroke: number;
  at: number;
  aisle: number;
  label: string;
}

interface Drawn {
  strokes: Stroke[];
  marks: Mark[];
}

export interface TripDrawing {
  trip: number;
  walked: Drawn;
  best: Drawn;
  /** How many strokes run side by side on each line. */
  slots: number[];
  aisles: number;
}

function strokesOf(shift: Shift, r: Runs, k: number, order: number[] | null): Drawn {
  const { pos } = shift.lines;
  const strokes: Stroke[] = [];
  const stops = shift.tourStops(k);
  const atLeg: number[] = []; // last stroke laid when leg i ended
  for (let i = r.tour[k]; i < r.tour[k + 1]; i++) {
    const a = pos[r.from[i]];
    const b = pos[r.to[i]];
    const red = r.red[i] === 1;
    const s = strokes[strokes.length - 1];
    if (s && s.line === r.line[i] && Math.sign(s.b - s.a) === Math.sign(b - a)) {
      const part = s.parts[s.parts.length - 1];
      if (part.red === red) part.b = b;
      else s.parts.push({ a, b, red });
      s.b = b;
    } else strokes.push({ line: r.line[i], a, b, parts: [{ a, b, red }], slot: 0 });
    atLeg[r.leg[i]] = strokes.length - 1;
  }

  // One number per place. A place picked twice shows both visits: "3, 9".
  const byPlace = new Map<string, { nums: number[]; mark: Mark }>();
  let at = 0;
  for (let i = 0; i < stops.length; i++) {
    at = atLeg[i] ?? at;
    const s = stops[order ? order[i] : i];
    const key = `${s.aisle}|${s.y}`;
    const old = byPlace.get(key);
    if (old) old.nums.push(i + 1);
    else byPlace.set(key, { nums: [i + 1], mark: { stroke: at, at: s.y, aisle: s.aisle, label: "" } });
  }
  const marks: Mark[] = [];
  for (const { nums, mark } of byPlace.values()) {
    const groups: string[] = [];
    for (let i = 0; i < nums.length; ) {
      let j = i;
      while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
      groups.push(i === j ? `${nums[i]}` : `${nums[i]}–${nums[j]}`);
      i = j + 1;
    }
    mark.label = groups.slice(0, 2).join(", ");
    marks.push(mark);
  }
  return { strokes, marks };
}

export function layTrip(shift: Shift, k: number): TripDrawing {
  const walked = strokesOf(shift, shift.walked, k, null);
  const best = strokesOf(shift, shift.best, k, shift.bestOrder(k));
  // Strokes that overlap on a line get their own slot, so there and back are two lines.
  const slots = new Array<number>(shift.lines.count).fill(0);
  const placed: Stroke[][] = slots.map(() => []);
  let floorSlots = slots;
  for (const set of [walked.strokes, best.strokes]) {
    const base = floorSlots.slice();
    for (const s of set) {
      const lo = Math.min(s.a, s.b);
      const hi = Math.max(s.a, s.b);
      let slot = base[s.line];
      while (placed[s.line].some((o) => o.slot === slot && Math.min(o.a, o.b) <= hi && Math.max(o.a, o.b) >= lo)) slot++;
      s.slot = slot;
      placed[s.line].push(s);
      slots[s.line] = Math.max(slots[s.line], slot + 1);
    }
    floorSlots = slots;
  }
  return { trip: k, walked, best, slots, aisles: shift.lines.aisles };
}

interface Seg {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  red: boolean;
}

export function drawTrip(
  ctx: Ctx,
  p: Projection,
  theme: Theme,
  labels: Labels,
  trip: TripDrawing,
  view: "walked" | "best",
) {
  const { dpr, layout } = p;
  /** Sideways offset of a stroke from the middle of its walkway, metres. */
  const offset = (s: Stroke) => {
    const n = trip.slots[s.line];
    const room = (s.line < trip.aisles ? p.aisle : p.cross) - 3 * dpr;
    const gap = n > 1 ? Math.min(5 * dpr, room / (n - 1)) : 0;
    return ((s.slot - (n - 1) / 2) * gap) / p.s;
  };
  const upright = (s: Stroke) => s.line < trip.aisles;

  const segments = (d: Drawn): Seg[] => {
    const out: Seg[] = [];
    const { strokes } = d;
    const spot = (s: Stroke, along: number) => {
      const o = offset(s);
      const [u, v] = upright(s)
        ? [s.line * layout.aislePitch + o, along]
        : [along, layout.crossAisles[s.line - trip.aisles] + o];
      return [p.x(u, v), p.y(u, v)] as const;
    };
    for (let i = 0; i < strokes.length; i++) {
      const s = strokes[i];
      const prev = strokes[i - 1];
      const next = strokes[i + 1];
      const from = prev && upright(prev) !== upright(s) ? offset(prev) : 0;
      const to = next && upright(next) !== upright(s) ? offset(next) : 0;
      if (!prev || !next) {
        // The door is in the middle of the walkway; step out to this stroke's place.
        const along = prev ? s.b : s.a;
        const mid = upright(s) ? [s.line * layout.aislePitch, along] : [along, layout.crossAisles[s.line - trip.aisles]];
        const [x1, y1] = spot(s, along);
        out.push({ x0: p.x(mid[0], mid[1]), y0: p.y(mid[0], mid[1]), x1, y1, red: s.parts[prev ? s.parts.length - 1 : 0].red });
      }
      if (prev && prev.line === s.line) {
        // Turning round: a small step across to the way back.
        const [x0, y0] = spot(prev, prev.b);
        const [x1, y1] = spot(s, s.a);
        out.push({ x0, y0, x1, y1, red: s.parts[0].red });
      }
      s.parts.forEach((q, j) => {
        const [x0, y0] = spot(s, q.a + (j === 0 ? from : 0));
        const [x1, y1] = spot(s, q.b + (j === s.parts.length - 1 ? to : 0));
        out.push({ x0, y0, x1, y1, red: q.red });
      });
    }
    return out;
  };

  const stroke = (segs: Seg[], width: number, colour: string, dash: number[]) => {
    ctx.beginPath();
    let x = NaN;
    let y = NaN;
    for (const s of segs) {
      if (s.x0 !== x || s.y0 !== y) ctx.moveTo(s.x0, s.y0);
      ctx.lineTo(s.x1, s.y1);
      x = s.x1;
      y = s.y1;
    }
    ctx.lineWidth = width * dpr;
    ctx.strokeStyle = colour;
    ctx.setLineDash(dash.map((n) => n * dpr));
    ctx.stroke();
    ctx.setLineDash([]);
  };

  ctx.lineCap = "butt";
  ctx.lineJoin = "round";
  const main = view === "walked" ? trip.walked : trip.best;
  if (view === "walked") {
    stroke(segments(trip.best), 1.25, css(theme.ink), [4, 3]);
    const segs = segments(trip.walked);
    ctx.lineCap = "round";
    stroke(segs.filter((s) => !s.red), 2.25, css(theme.ink), []);
    stroke(segs.filter((s) => s.red), 2.25, css(theme.waste), []);
  } else {
    ctx.lineCap = "round";
    stroke(segments(trip.best), 2.25, css(theme.ink), []);
  }

  numbers(ctx, p, theme, labels, main, offset);
}

/** Stop dots, and their numbers on the rack beside them where there is room. */
function numbers(
  ctx: Ctx,
  p: Projection,
  theme: Theme,
  labels: Labels,
  d: Drawn,
  offset: (s: Stroke) => number,
) {
  const { dpr, layout } = p;
  const r = 3 * dpr;
  const spots = d.marks.map((m) => {
    const s = d.strokes[m.stroke];
    const u = m.aisle * layout.aislePitch;
    const o = s && s.line === m.aisle ? offset(s) : 0;
    const x = p.x(u + o, m.at);
    const y = p.y(u + o, m.at);
    return { x, y, cx: p.x(u, m.at), cy: p.y(u, m.at), label: m.label };
  });
  ctx.fillStyle = css(theme.floor);
  ctx.beginPath();
  for (const { x, y } of spots) {
    ctx.moveTo(x + r + 1.5 * dpr, y);
    ctx.arc(x, y, r + 1.5 * dpr, 0, 7);
  }
  ctx.fill();
  ctx.fillStyle = css(theme.ink);
  ctx.beginPath();
  for (const { x, y } of spots) {
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, 7);
  }
  ctx.fill();

  // First and last stop matter most, then the rest in visiting order.
  const turn = spots.map((_, i) => i);
  if (turn.length > 2) turn.splice(1, 0, turn.pop()!);
  for (const i of turn) labels.place(spots[i].label, spots[i].cx, spots[i].cy);
  labels.draw();
}
