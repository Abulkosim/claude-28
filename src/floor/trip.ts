import type { Projection } from "./project";
import { css, type Theme } from "./theme";
import type { Runs, Shift } from "./shift";
import type { Labels } from "./text";

type Ctx = CanvasRenderingContext2D;

/** CSS pixels. */
const LINE = 2;
/** Between the two lanes of a walkway. */
const LANE = 5;
const DOT = 2.75;
/** Direction ticks: one per straight stretch, another for every so much more of it, and the room each has to itself. */
const TICK_EVERY = 320;
const TICK_ROOM = 24;
const TICK_DOOR = 30;
/** Passes that share a lane share its ticks: none within this of another on the same line. */
const TICK_SAME = 150;

/** A walk along one line in one direction, over a stretch where nothing about it changes. */
interface Piece {
  a: number;
  b: number;
  red: boolean;
  lane: -1 | 0 | 1;
  /** Every pass that shares this lane here goes the same way. */
  oneWay: boolean;
}

/** A straight walk in one direction along one line, stops on the way included. */
interface Stroke {
  line: number;
  a: number;
  b: number;
  pieces: Piece[];
}

interface Mark {
  /** Which stroke the stop is on, and where along it. */
  stroke: number;
  at: number;
  aisle: number;
  /** Every place in the order this location has: 13, 19 and 21. */
  nums: number[];
}

/** A stretch of one lane that was walked more than once. */
interface Repeat {
  line: number;
  a: number;
  b: number;
  lane: -1 | 0 | 1;
  times: number;
  red: boolean;
}

interface Route {
  strokes: Stroke[];
  marks: Mark[];
  /** Stroke of each run, counted from the trip's first. */
  strokeOf: number[];
  repeats: Repeat[];
}

export interface TripDrawing {
  trip: number;
  walked: Route;
  best: Route;
  aisles: number;
}

interface Pass {
  stroke: number;
  red: boolean;
  dir: number;
  lane: -1 | 0 | 1 | null;
}

/**
 * At most two lines side by side, however often a walkway was walked. Two
 * passes get a line each. From three on, the needed ones share one lane and
 * the wasted ones the other, and a small "×3" says how many they are. The
 * lanes are the ones the bands use: red on the right of aisles and on the outer
 * side of cross aisles.
 */
function assignLanes(strokes: Stroke[]): Repeat[] {
  const repeats: Repeat[] = [];
  const byLine = new Map<number, number[]>();
  strokes.forEach((s, i) => byLine.set(s.line, [...(byLine.get(s.line) ?? []), i]));
  for (const [line, own] of byLine) {
    const cuts = [...new Set(own.flatMap((i) => strokes[i].pieces.flatMap((q) => [q.a, q.b])))].sort((x, y) => x - y);
    const cells = cuts.slice(1).map((hi, i) => {
      const mid = (cuts[i] + hi) / 2;
      const passes: Pass[] = [];
      for (const stroke of own) {
        const q = strokes[stroke].pieces.find((e) => mid > Math.min(e.a, e.b) && mid < Math.max(e.a, e.b));
        if (q) passes.push({ stroke, red: q.red, dir: Math.sign(q.b - q.a), lane: null });
      }
      return { lo: cuts[i], hi, passes };
    });
    const settled = (c: { passes: Pass[] }) => c.passes.every((q) => q.lane !== null);
    for (const { passes } of cells) {
      if (passes.length > 2 || (passes.length === 2 && passes[0].red !== passes[1].red)) {
        for (const q of passes) q.lane = q.red ? 1 : -1;
      }
    }
    // The rest carry on in the lane they have next door, so lines don't hop.
    const follow = (i: number, j: number) => {
      const c = cells[i];
      const next = cells[j];
      if (!next || settled(c) || !settled(next)) return;
      const lanes = c.passes.map((q) => next.passes.find((o) => o.stroke === q.stroke)?.lane ?? null);
      if (c.passes.length === 1) c.passes[0].lane = lanes[0];
      else {
        const k = lanes.findIndex((l) => l !== null && l !== 0);
        if (k < 0 || lanes[0] === lanes[1]) return;
        c.passes[k].lane = lanes[k];
        c.passes[1 - k].lane = lanes[k] === 1 ? -1 : 1;
      }
    };
    for (let i = 1; i < cells.length; i++) follow(i, i - 1);
    for (let i = cells.length - 2; i >= 0; i--) follow(i, i + 1);
    cells.forEach((c, i) => {
      follow(i, i - 1);
      if (!settled(c)) c.passes.forEach((q, k) => (q.lane = k === 0 ? -1 : 1));
    });
    // Where one lane is all there is, it runs down the middle.
    for (let i = 0; i < cells.length; ) {
      let j = i;
      while (j < cells.length && cells[j].passes.length) j++;
      const all = cells.slice(i, j).flatMap((c) => c.passes);
      if (new Set(all.map((q) => q.lane)).size === 1) for (const q of all) q.lane = 0;
      i = Math.max(j, i + 1);
    }

    for (const lane of [-1, 0, 1] as const) {
      let last: Repeat | null = null;
      for (const c of cells) {
        const here = c.passes.filter((q) => q.lane === lane);
        if (here.length < 2) last = null;
        else if (last && last.times === here.length && last.red === here[0].red) last.b = c.hi;
        else repeats.push((last = { line, a: c.lo, b: c.hi, lane, times: here.length, red: here[0].red }));
      }
    }

    for (const i of own) {
      const s = strokes[i];
      const mine = cells.flatMap((c) => {
        const q = c.passes.find((o) => o.stroke === i);
        if (!q) return [];
        const oneWay = c.passes.every((o) => o.lane !== q.lane || o.dir === q.dir);
        return [{ a: c.lo, b: c.hi, red: q.red, lane: q.lane!, oneWay }];
      });
      const forward = s.b > s.a;
      if (!forward) mine.reverse();
      s.pieces = [];
      for (const c of mine) {
        const [a, b] = forward ? [c.a, c.b] : [c.b, c.a];
        const end = s.pieces[s.pieces.length - 1];
        if (end && end.red === c.red && end.lane === c.lane && end.oneWay === c.oneWay) end.b = b;
        else s.pieces.push({ ...c, a, b });
      }
    }
  }
  return repeats;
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
    const piece: Piece = { a, b, red, lane: 0, oneWay: true };
    if (s && s.line === r.line[i] && Math.sign(s.b - s.a) === Math.sign(b - a)) {
      s.pieces.push(piece);
      s.b = b;
    } else strokes.push({ line: r.line[i], a, b, pieces: [piece] });
    atLeg[r.leg[i]] = strokes.length - 1;
    strokeOf.push(strokes.length - 1);
  }
  const repeats = assignLanes(strokes);

  const byPlace = new Map<string, Mark>();
  let at = 0;
  for (let i = 0; i < stops.length; i++) {
    at = atLeg[i] ?? at;
    const s = stops[order ? order[i] : i];
    const key = `${s.aisle}|${s.y}`;
    const old = byPlace.get(key);
    if (old) old.nums.push(i + 1);
    else byPlace.set(key, { nums: [i + 1], stroke: at, at: s.y, aisle: s.aisle });
  }
  return { strokes, marks: [...byPlace.values()], strokeOf, repeats };
}

export function layTrip(shift: Shift, k: number): TripDrawing {
  return {
    trip: k,
    walked: routeOf(shift, shift.walked, k, null),
    best: routeOf(shift, shift.best, k, shift.bestOrder(k)),
    aisles: shift.lines.aisles,
  };
}

type Spot = [number, number];

interface Seg {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  red: boolean;
  oneWay: boolean;
  /** Walked before this piece, and its length, device pixels. */
  d: number;
  len: number;
  /** Index of the stroke it belongs to. */
  stroke: number;
}

/** A place on a line, in one of its lanes. Never outside its walkway. */
function laneSpot(p: Projection, aisles: number, line: number, lane: number, along: number): Spot {
  const { dpr, layout } = p;
  const aisle = line < aisles;
  const room = (aisle ? p.aisle : p.cross) - (LINE + 1) * dpr;
  // The front cross aisle's outer side is towards the door, every other one's towards the back.
  const o = (lane * Math.max(0, Math.min(LANE * dpr, room)) * (line === aisles ? -1 : 1)) / 2;
  const [u, v] = aisle ? [line * layout.aislePitch, along] : [along, layout.crossAisles[line - aisles]];
  const x = p.x(u, v);
  const y = p.y(u, v);
  // Lanes are pixels, so they are added after the projection, whichever way it is turned.
  return aisle !== p.turned ? [x + o, y] : [x, y - o * (p.turned ? -1 : 1)];
}

const pieceAt = (s: Stroke, along: number) =>
  s.pieces.find((q) => along >= Math.min(q.a, q.b) && along <= Math.max(q.a, q.b)) ?? s.pieces[s.pieces.length - 1];

/** The route as one unbroken line of pieces, from the door and back to it. */
export function pathOf(p: Projection, trip: TripDrawing, route: Route) {
  const { strokes } = route;
  const { aisles } = trip;
  const segs: Seg[] = [];
  let total = 0;
  let stroke = 0;
  const add = ([x0, y0]: Spot, [x1, y1]: Spot, { red, oneWay }: Piece) => {
    const len = Math.abs(x1 - x0) + Math.abs(y1 - y0);
    if (len === 0) return;
    segs.push({ x0, y0, x1, y1, red, oneWay, d: total, len, stroke });
    total += len;
  };
  const upright = (s: Stroke) => s.line < aisles;
  const head = (s: Stroke) => laneSpot(p, aisles, s.line, s.pieces[0].lane, s.a);
  const tail = (s: Stroke) => laneSpot(p, aisles, s.line, s.pieces[s.pieces.length - 1].lane, s.b);
  /** Where two strokes on different lines meet: each one's own lane. A line drawn upright on the canvas fixes x, the other y. */
  const corner = (s: Stroke, mine: Spot, other: Spot): Spot => (upright(s) !== p.turned ? [mine[0], other[1]] : [other[0], mine[1]]);
  strokes.forEach((s, i) => {
    stroke = i;
    const prev = strokes[i - 1];
    const next = strokes[i + 1];
    const start = prev && upright(prev) !== upright(s) ? corner(s, head(s), tail(prev)) : head(s);
    const end = next && upright(next) !== upright(s) ? corner(s, tail(s), head(next)) : tail(s);
    const { pieces } = s;
    // The door is in the middle of the walkway; step out to this stroke's lane. Turning round is a step across.
    if (!prev) add(laneSpot(p, aisles, s.line, 0, s.a), start, pieces[0]);
    else if (upright(prev) === upright(s)) add(tail(prev), start, pieces[0]);
    pieces.forEach((q, j) => {
      const from = j === 0 ? start : laneSpot(p, aisles, s.line, q.lane, q.a);
      const to = j === pieces.length - 1 ? end : laneSpot(p, aisles, s.line, q.lane, q.b);
      if (j > 0) add(laneSpot(p, aisles, s.line, pieces[j - 1].lane, q.a), from, q);
      add(from, to, q);
    });
    if (!next) add(end, laneSpot(p, aisles, s.line, 0, s.b), pieces[pieces.length - 1]);
  });
  const stops = route.marks.map((m) => {
    const s = strokes[m.stroke];
    const lane = s && s.line === m.aisle ? pieceAt(s, m.at).lane : 0;
    const [x, y] = laneSpot(p, aisles, m.aisle, lane, m.at);
    // How far along the route: the nearest point of the stroke it was picked on.
    let d = 0;
    let off = Infinity;
    for (const q of segs) {
      if (q.stroke !== m.stroke) continue;
      const f = Math.min(1, Math.max(0, ((x - q.x0) * (q.x1 - q.x0) + (y - q.y0) * (q.y1 - q.y0)) / q.len ** 2));
      const away = Math.abs(q.x0 + (q.x1 - q.x0) * f - x) + Math.abs(q.y0 + (q.y1 - q.y0) * f - y);
      if (away < off - 0.01) [off, d] = [away, q.d + q.len * f];
    }
    return { x, y, aisle: m.aisle, nums: m.nums, d };
  });
  return { segs, total, stops };
}

/** Where the picker of this trip is, on the line that is drawn for it. */
export function onRoute(p: Projection, shift: Shift, trip: TripDrawing, view: "walked" | "best", run: number, part: number) {
  const r = shift[view];
  const route = trip[view];
  const { pos } = shift.lines;
  const s = route.strokes[route.strokeOf[run - r.tour[trip.trip]]];
  const a = pos[r.from[run]];
  const along = a + (pos[r.to[run]] - a) * part;
  return laneSpot(p, trip.aisles, s.line, pieceAt(s, along).lane, along);
}

/** 4, 5, 6 and 9 as "4–6, 9". */
export function numbersText(nums: number[]): string {
  const groups: string[] = [];
  for (let i = 0; i < nums.length; ) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    groups.push(i === j ? `${nums[i]}` : `${nums[i]}–${nums[j]}`);
    i = j + 1;
  }
  return groups.join(", ");
}

interface Numbered {
  nums: number[];
  dots: { x: number; y: number; d: number }[];
}

/**
 * A number for every stop. One that has no room beside its own dot shares a
 * label with its nearest neighbour in the aisle, "8, 12" between the two dots,
 * rather than go missing. Returns the labels, and the numbers nothing could be
 * done for.
 */
export function placeNumbers(
  labels: Labels,
  stops: { x: number; y: number; d: number; aisle: number; nums: number[] }[],
  dpr: number,
  upTo = Infinity,
): { text: string; nums: number[] }[] {
  let items: (Numbered & { aisle: number })[] = stops.map((s) => ({ nums: s.nums, aisle: s.aisle, dots: [s] }));
  // First and last stop matter most, then the rest in visiting order.
  if (items.length > 2) items.splice(1, 0, items.pop()!);
  const r = DOT * dpr;
  const start = labels.keep();
  for (;;) {
    const done: { text: string; nums: number[] }[] = [];
    let stuck = -1;
    for (let i = 0; i < items.length && stuck < 0; i++) {
      const { nums, dots } = items[i];
      const shown = dots.every((q) => q.d <= upTo);
      const full = numbersText(nums);
      const short = nums.length > 3 ? `${nums.slice(0, 3).join(", ")} +${nums.length - 3}` : full;
      // Clear of every line if it can be, else across one: the halo keeps it legible.
      const text = [full, short].find((s) => [false, true].some((over) => dots.some((q) => labels.beside(s, q.x, q.y, r, { shown, over }))));
      if (text) done.push({ text, nums });
      else stuck = i;
    }
    if (stuck < 0) return done;
    const me = items[stuck];
    const far = (o: Numbered) => Math.min(...o.dots.flatMap((a) => me.dots.map((b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y))));
    const near = items.filter((o) => o !== me && o.aisle === me.aisle && far(o) < 60 * dpr).sort((a, b) => far(a) - far(b))[0];
    if (!near) {
      // Nobody to share with: this one goes in ahead of all others.
      if (stuck === 0) items = items.slice(1);
      else items = [me, ...items.filter((o) => o !== me)];
      if (items.length === 0) return done;
      labels.back(start);
      continue;
    }
    near.nums = [...near.nums, ...me.nums].sort((a, b) => a - b);
    near.dots = [...near.dots, ...me.dots];
    items = items.filter((o) => o !== me);
    labels.back(start);
  }
}

/**
 * One route of one trip. `reveal` 0..1 draws it from the first stop onward.
 * It leaves from the door's square and comes back to it; a tick just outside
 * the door on each says which is which.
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
  const route = trip[view];
  const { segs, total, stops } = pathOf(p, trip, route);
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

  const marks = ticks(segs, stops, dpr);
  for (const { x, y, dx, dy, d, red } of marks) {
    if (d > upTo) continue;
    const a = 3.5 * dpr;
    ctx.beginPath();
    ctx.moveTo(x - dx * a - dy * a, y - dy * a + dx * a);
    ctx.lineTo(x + dx * a * 0.6, y + dy * a * 0.6);
    ctx.lineTo(x - dx * a + dy * a, y - dy * a - dx * a);
    ctx.lineWidth = 1.75 * dpr;
    ctx.strokeStyle = css(red ? theme.waste : theme.ink);
    ctx.stroke();
  }

  for (const [r, colour] of [[DOT + 1.25, theme.floor], [DOT, theme.ink]] as const) {
    ctx.fillStyle = css(colour);
    ctx.beginPath();
    for (const { x, y, d } of stops) {
      if (d > upTo) continue;
      ctx.moveTo(x + r * dpr, y);
      ctx.arc(x, y, r * dpr, 0, 7);
    }
    ctx.fill();
  }

  blockRoute(labels, segs, stops, marks, dpr);
  placeNumbers(labels, stops, dpr, upTo);

  // From here on nothing may cover a tick.
  for (const { x, y } of marks) labels.reserve(x, y, 4 * dpr);

  // How often a shared lane was walked, wherever along it there is room, on the
  // lane's own side of the walkway if possible. Longest first.
  const spans = route.repeats.map((q) => {
    const [a, b, mid] = [laneSpot(p, trip.aisles, q.line, q.lane, q.a), laneSpot(p, trip.aisles, q.line, q.lane, q.b), laneSpot(p, trip.aisles, q.line, 0, q.a)];
    return { q, a, b, len: Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]), out: [Math.sign(a[0] - mid[0]), Math.sign(a[1] - mid[1])] as Spot };
  });
  for (const { q, a, b, len, out } of spans.sort((x, y) => y.len - x.len)) {
    if (len < 14 * dpr) continue;
    const colour = q.red ? theme.waste : theme.ink;
    const tries = [...(q.lane ? [{ side: out }] : []), {}, { over: true }];
    tries.some((how) =>
      [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9].some((f) =>
        labels.beside(`×${q.times}`, a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, (LINE / 2) * dpr, { shown: reveal >= 1, colour, ...how }),
      ),
    );
  }
  labels.draw();
}

/** What numbers keep off: lines if they can, dots always. */
export function blockRoute(
  labels: Labels,
  segs: Seg[],
  stops: { x: number; y: number }[],
  marks: { x: number; y: number }[],
  dpr: number,
) {
  const pad = (LINE / 2 + 0.5) * dpr;
  for (const s of segs) {
    labels.line(Math.min(s.x0, s.x1) - pad, Math.min(s.y0, s.y1) - pad, Math.max(s.x0, s.x1) + pad, Math.max(s.y0, s.y1) + pad);
  }
  for (const { x, y } of marks) labels.line(x - 4 * dpr, y - 4 * dpr, x + 4 * dpr, y + 4 * dpr);
  for (const s of stops) labels.reserve(s.x, s.y, DOT * dpr);
}

/** Places for direction ticks: on each straight stretch, clear of stops, of each other, and of lanes walked both ways. */
export function ticks(segs: Seg[], stops: { x: number; y: number }[], dpr: number) {
  const out: { x: number; y: number; dx: number; dy: number; d: number; red: boolean }[] = [];
  const room = TICK_ROOM * dpr;
  const dir = (s: Seg) => [Math.sign(s.x1 - s.x0), Math.sign(s.y1 - s.y0)];
  const stretches: { from: number; to: number; dx: number; dy: number }[] = [];
  for (let i = 0; i < segs.length; ) {
    const [dx, dy] = dir(segs[i]);
    let j = i;
    // A hop between lanes, a few pixels long, does not end a stretch.
    for (let k = i + 1; k < segs.length; k++) {
      const [ex, ey] = dir(segs[k]);
      if (ex === dx && ey === dy) j = k;
      else if (segs[k].len > LANE * dpr + 1 || ex === -dx && ey === -dy) break;
    }
    if (segs.slice(i, j + 1).some((s) => s.len > LANE * dpr + 1)) stretches.push({ from: i, to: j, dx, dy });
    i = j + 1;
  }
  const put = (from: number, to: number, dx: number, dy: number, d: number) => {
    const s = segs.slice(from, to + 1).find((q) => d >= q.d && d <= q.d + q.len);
    if (!s || !s.oneWay || Math.sign(s.x1 - s.x0) !== dx || Math.sign(s.y1 - s.y0) !== dy) return false;
    const x = s.x0 + dx * (d - s.d);
    const y = s.y0 + dy * (d - s.d);
    if ([...stops, ...out].some((a) => Math.hypot(a.x - x, a.y - y) < room)) return false;
    if (out.some((a) => a.dx === dx && a.dy === dy && Math.abs((a.x - x) * dy) + Math.abs((a.y - y) * dx) < 1 && Math.hypot(a.x - x, a.y - y) < TICK_SAME * dpr)) return false;
    out.push({ x, y, dx, dy, d, red: s.red });
    return true;
  };
  const span = (i: number) => [segs[stretches[i].from].d, segs[stretches[i].to].d + segs[stretches[i].to].len];
  const clear = 10 * dpr;
  const last = stretches.length - 1;
  // Out of the door and back to it first: those two have to be there.
  for (const i of last > 0 ? [0, last] : last === 0 ? [0] : []) {
    const { from, to, dx, dy } = stretches[i];
    const [a, b] = span(i);
    for (let step = TICK_DOOR * dpr; step < b - a - clear; step += 6 * dpr) {
      if (put(from, to, dx, dy, i === 0 ? a + step : b - step)) break;
    }
  }
  stretches.forEach(({ from, to, dx, dy }, i) => {
    const [a, b] = span(i);
    const n = Math.max(1, Math.round((b - a) / (TICK_EVERY * dpr)));
    if ((i === 0 || i === last) && n === 1) return;
    for (let k = 0; k < n; k++) {
      for (const f of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82]) {
        const d = a + ((k + f) / n) * (b - a);
        if (d - a < clear || b - d < clear) continue;
        if (put(from, to, dx, dy, d)) break;
      }
    }
  });
  return out;
}
