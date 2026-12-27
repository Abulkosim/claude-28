import type { Projection } from "./project";
import { css, type Rgb, type Theme } from "./theme";
import type { Runs, Shift } from "./shift";
import type { Labels } from "./text";

type Ctx = CanvasRenderingContext2D;

/** CSS pixels. */
const LINE = 2;
const LANE = 4.5;
const LANES = 3;
const DOT = 2.75;
const END = 4.25;
/** Direction ticks: how far apart, and how much clear line one needs either side. */
const TICK_EVERY = 95;
const TICK_CLEAR = 11;

/** A straight walk in one direction along one line, stops on the way included. */
interface Stroke {
  line: number;
  a: number;
  b: number;
  parts: { a: number; b: number; red: boolean }[];
  /** Place among the strokes of this route that overlap it on its line. */
  slot: number;
}

interface Mark {
  /** Which stroke the stop is on, and where along it. */
  stroke: number;
  at: number;
  aisle: number;
  label: string;
}

interface Route {
  strokes: Stroke[];
  marks: Mark[];
  /** Stroke of each run, counted from the trip's first. */
  strokeOf: number[];
  /** How many strokes want to run side by side on each line. */
  slots: Map<number, number>;
}

export interface TripDrawing {
  trip: number;
  walked: Route;
  best: Route;
  aisles: number;
}

function routeOf(shift: Shift, r: Runs, k: number, order: number[] | null): Route {
  const { pos } = shift.lines;
  const strokes: Stroke[] = [];
  const strokeOf: number[] = [];
  const stops = shift.tourStops(k);
  const atLeg: number[] = []; // last stroke laid when leg i ended
  for (let i = r.tour[k]; i < r.tour[k + 1]; i++) {
    const a = pos[r.from[i]];
    const b = pos[r.to[i]];
    const red = r.waste[i] > 0;
    const s = strokes[strokes.length - 1];
    if (s && s.line === r.line[i] && Math.sign(s.b - s.a) === Math.sign(b - a)) {
      const part = s.parts[s.parts.length - 1];
      if (part.red === red) part.b = b;
      else s.parts.push({ a, b, red });
      s.b = b;
    } else strokes.push({ line: r.line[i], a, b, parts: [{ a, b, red }], slot: 0 });
    atLeg[r.leg[i]] = strokes.length - 1;
    strokeOf.push(strokes.length - 1);
  }

  // Strokes that overlap on a line each get a slot, so there and back are two lines.
  const slots = new Map<number, number>();
  strokes.forEach((s, i) => {
    const lo = Math.min(s.a, s.b);
    const hi = Math.max(s.a, s.b);
    const beside = strokes.slice(0, i).filter((o) => o.line === s.line && Math.min(o.a, o.b) <= hi && Math.max(o.a, o.b) >= lo);
    while (beside.some((o) => o.slot === s.slot)) s.slot++;
    slots.set(s.line, Math.max(slots.get(s.line) ?? 0, s.slot + 1));
  });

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
  return { strokes, marks, strokeOf, slots };
}

export function layTrip(shift: Shift, k: number): TripDrawing {
  return {
    trip: k,
    walked: routeOf(shift, shift.walked, k, null),
    best: routeOf(shift, shift.best, k, shift.bestOrder(k)),
    aisles: shift.lines.aisles,
  };
}

interface Seg {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  red: boolean;
  /** Walked before this piece, and its length, device pixels. */
  d: number;
  len: number;
  /** Index of the stroke it belongs to. */
  stroke: number;
}

/** Where each stroke runs on the canvas: in its own lane, never outside its walkway. */
function lanes(p: Projection, trip: TripDrawing, route: Route) {
  const { dpr, layout } = p;
  const offset = (s: Stroke) => {
    const room = (s.line < trip.aisles ? p.aisle : p.cross) - (LINE + 1) * dpr;
    const fit = Math.max(1, Math.min(LANES, 1 + Math.floor(room / (LANE * dpr))));
    const n = Math.min(fit, route.slots.get(s.line) ?? 1);
    // More passes than lanes: the later ones share, rather than fill the walkway solid.
    return (((s.slot % n) - (n - 1) / 2) * LANE * dpr) / p.s;
  };
  const upright = (s: Stroke) => s.line < trip.aisles;
  const spot = (s: Stroke, along: number, o = offset(s)): [number, number] => {
    const [u, v] = upright(s)
      ? [s.line * layout.aislePitch, along]
      : [along, layout.crossAisles[s.line - trip.aisles]];
    const px = o * p.s;
    // Lanes are pixels, so they are added after the projection, whichever way it is turned.
    const x = p.x(u, v);
    const y = p.y(u, v);
    return upright(s) !== p.turned ? [x + px, y] : [x, y - px * (p.turned ? -1 : 1)];
  };
  return { spot, upright };
}

/** The route as one unbroken line of pieces, from the door and back to it. */
export function pathOf(p: Projection, trip: TripDrawing, route: Route) {
  const { spot, upright } = lanes(p, trip, route);
  const { strokes } = route;
  const segs: Seg[] = [];
  let total = 0;
  let stroke = 0;
  const add = ([x0, y0]: [number, number], [x1, y1]: [number, number], red: boolean) => {
    const len = Math.abs(x1 - x0) + Math.abs(y1 - y0);
    if (len === 0) return;
    segs.push({ x0, y0, x1, y1, red, d: total, len, stroke });
    total += len;
  };
  /** Where two strokes on different lines meet: each one's own lane. */
  const corner = (a: Stroke, along: number, b: Stroke): [number, number] => {
    const [ax, ay] = spot(a, along);
    const [bx, by] = spot(b, b === strokes[strokes.indexOf(a) + 1] ? b.a : b.b);
    // A line drawn vertically on the canvas fixes x, the other one fixes y.
    return upright(a) !== p.turned ? [ax, by] : [bx, ay];
  };
  strokes.forEach((s, i) => {
    stroke = i;
    const prev = strokes[i - 1];
    const next = strokes[i + 1];
    const start = prev && upright(prev) !== upright(s) ? corner(s, s.a, prev) : spot(s, s.a);
    const end = next && upright(next) !== upright(s) ? corner(s, s.b, next) : spot(s, s.b);
    // The door is in the middle of the walkway; step out to this stroke's lane. Turning round is a step across.
    if (!prev) add(spot(s, s.a, 0), start, s.parts[0].red);
    else if (upright(prev) === upright(s)) add(spot(prev, prev.b), start, s.parts[0].red);
    s.parts.forEach((q, j) =>
      add(j === 0 ? start : spot(s, q.a), j === s.parts.length - 1 ? end : spot(s, q.b), q.red),
    );
    if (!next) add(end, spot(s, s.b, 0), s.parts[s.parts.length - 1].red);
  });
  const stops = route.marks.map((m) => {
    const s = route.strokes[m.stroke];
    const u = m.aisle * p.layout.aislePitch;
    const [x, y] = s && s.line === m.aisle ? spot(s, m.at) : [p.x(u, m.at), p.y(u, m.at)];
    // How far along the route: the nearest point of the stroke it was picked on.
    let d = 0;
    let off = Infinity;
    for (const q of segs) {
      if (q.stroke !== m.stroke) continue;
      const f = Math.min(1, Math.max(0, ((x - q.x0) * (q.x1 - q.x0) + (y - q.y0) * (q.y1 - q.y0)) / q.len ** 2));
      const away = Math.abs(q.x0 + (q.x1 - q.x0) * f - x) + Math.abs(q.y0 + (q.y1 - q.y0) * f - y);
      if (away < off - 0.01) [off, d] = [away, q.d + q.len * f];
    }
    return { x, y, aisle: m.aisle, label: m.label, d };
  });
  const at = (d: number) => {
    const s = segs.find((q) => d <= q.d + q.len) ?? segs[segs.length - 1];
    const f = Math.min(1, Math.max(0, (d - s.d) / s.len));
    return { x: s.x0 + (s.x1 - s.x0) * f, y: s.y0 + (s.y1 - s.y0) * f };
  };
  return { segs, total, stops, at };
}

/** Where the picker of this trip is, on the line that is drawn for it. */
export function onRoute(p: Projection, shift: Shift, trip: TripDrawing, view: "walked" | "best", run: number, part: number) {
  const r = shift[view];
  const route = trip[view];
  const { pos } = shift.lines;
  const a = pos[r.from[run]];
  const s = route.strokes[route.strokeOf[run - r.tour[trip.trip]]];
  return lanes(p, trip, route).spot(s, a + (pos[r.to[run]] - a) * part);
}

/**
 * One route of one trip. `reveal` 0..1 draws it from the first stop onward.
 * An open ring marks where it leaves the door and a full one where it comes back.
 */
export function drawTrip(
  ctx: Ctx,
  p: Projection,
  theme: Theme,
  labels: Labels,
  trip: TripDrawing,
  view: "walked" | "best",
  reveal: number,
) {
  const { dpr } = p;
  const { segs, total, stops, at } = pathOf(p, trip, trip[view]);
  if (!segs.length) return;
  const from = stops.length ? stops[0].d : 0;
  const upTo = reveal >= 1 ? total + 1 : from + (total - from) * reveal;

  // Lines. Red goes on last so that a crossing never hides it.
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const red of [false, true]) {
    ctx.beginPath();
    for (const s of segs) {
      if (s.red !== red || s.d >= upTo) continue;
      const f = Math.min(1, (upTo - s.d) / s.len);
      ctx.moveTo(s.x0, s.y0);
      ctx.lineTo(s.x0 + (s.x1 - s.x0) * f, s.y0 + (s.y1 - s.y0) * f);
    }
    ctx.lineWidth = LINE * dpr;
    ctx.strokeStyle = css(red ? theme.waste : theme.ink);
    ctx.stroke();
  }

  const discs = (list: { x: number; y: number }[], r: number, colour: Rgb) => {
    ctx.fillStyle = css(colour);
    ctx.beginPath();
    for (const { x, y } of list) {
      ctx.moveTo(x + r * dpr, y);
      ctx.arc(x, y, r * dpr, 0, 7);
    }
    ctx.fill();
  };

  // Leaving and coming back, just clear of the door's square. The way back sits further out, so the two never touch.
  const out = at(Math.min(20 * dpr, from * 0.6));
  const last = stops.reduce((m, s) => Math.max(m, s.d), 0);
  const back = at(total - Math.min(33 * dpr, (total - last) * 0.6));
  const done = upTo >= total;

  for (const t of ticks(segs, [...stops, out, back], dpr)) {
    if (t.d > upTo) continue;
    const { x, y, dx, dy } = t;
    const a = 3.25 * dpr;
    ctx.beginPath();
    ctx.moveTo(x - dx * a - dy * a, y - dy * a + dx * a);
    ctx.lineTo(x + dx * a * 0.6, y + dy * a * 0.6);
    ctx.lineTo(x - dx * a + dy * a, y - dy * a - dx * a);
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeStyle = css(t.red ? theme.waste : theme.ink);
    ctx.stroke();
  }

  const seen = stops.filter((s) => s.d <= upTo);
  discs(seen, DOT + 1.25, theme.floor);
  discs(seen, DOT, theme.ink);
  discs([out], END + 1.25, theme.floor);
  discs([out], END, theme.ink);
  discs([out], END - 1.75, theme.floor);
  if (done) {
    discs([back], END + 1.25, theme.floor);
    discs([back], END, theme.ink);
  }

  // Numbers keep off lines, dots and the door. One that has no room beside its own dot is left out.
  const pad = (LINE / 2 + 0.5) * dpr;
  for (const s of segs) {
    labels.block(Math.min(s.x0, s.x1) - pad, Math.min(s.y0, s.y1) - pad, Math.max(s.x0, s.x1) + pad, Math.max(s.y0, s.y1) + pad);
  }
  for (const s of stops) labels.reserve(s.x, s.y, DOT * dpr);
  for (const s of [out, back]) labels.reserve(s.x, s.y, END * dpr);
  const turn = stops.map((_, i) => i);
  if (turn.length > 2) turn.splice(1, 0, turn.pop()!);
  for (const i of turn) {
    const s = stops[i];
    labels.beside(s.label, s.x, s.y, DOT * dpr, s.d <= upTo);
  }
  labels.draw();
}

/** Places for direction ticks: along each straight stretch, away from corners, stops and anything a later lane covers. */
function ticks(segs: Seg[], avoid: { x: number; y: number }[], dpr: number) {
  const out: { x: number; y: number; dx: number; dy: number; d: number; red: boolean }[] = [];
  const clear = TICK_CLEAR * dpr;
  // Pieces that only change colour are one stretch.
  for (let i = 0; i < segs.length; ) {
    const dir = (s: Seg) => [Math.sign(s.x1 - s.x0), Math.sign(s.y1 - s.y0)];
    const [dx, dy] = dir(segs[i]);
    let j = i;
    while (j + 1 < segs.length && dir(segs[j + 1])[0] === dx && dir(segs[j + 1])[1] === dy) j++;
    const start = segs[i];
    const len = segs[j].d + segs[j].len - start.d;
    const n = len < 2.4 * clear ? 0 : Math.max(1, Math.round(len / (TICK_EVERY * dpr)));
    for (let k = 0; k < n; k++) {
      for (const nudge of [0, 8, -8, 16, -16, 24, -24]) {
        const f = ((k + 0.5) / n) * len + nudge * dpr;
        if (f < clear || f > len - clear) continue;
        const x = start.x0 + dx * f;
        const y = start.y0 + dy * f;
        if (avoid.some((a) => Math.abs(a.x - x) + Math.abs(a.y - y) < clear)) continue;
        if (out.some((a) => Math.abs(a.x - x) < 9 * dpr && Math.abs(a.y - y) < 9 * dpr)) continue;
        const d = start.d + f;
        const on = segs.slice(i, j + 1).find((s) => d <= s.d + s.len)!;
        out.push({ x, y, dx, dy, d, red: on.red });
        break;
      }
    }
    i = j + 1;
  }
  return out;
}
