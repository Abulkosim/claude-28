import type { Stop } from "../engine/types";
import { doorSide, NAME_PX, rackSplit, type Projection } from "./project";
import { currentRun, type Shift } from "./shift";
import { css, flow, isDark, mixed, type Theme } from "./theme";
import { drawTrip, onRoute, type TripDrawing } from "./trip";
import type { Band, Ghost } from "./bands";
import { rackCells } from "./heat";
import { pickerPoint } from "./lanes";
import { drawMarks, placeMarks, type Mark } from "./marks";
import { Labels } from "./text";

type Ctx = CanvasRenderingContext2D;

export interface PlanText {
  door: string;
  aisleNames?: string[];
  font: string;
}

/** The racks. */
export function drawPlan(ctx: Ctx, p: Projection, theme: Theme) {
  const { layout } = p;
  const last = layout.aisles - 1;
  for (let c = 0; c + 1 < layout.crossAisles.length; c++) {
    const v0 = p.turned ? p.crossEdge(c) + p.cross : p.crossEdge(c + 1) + p.cross;
    const v1 = p.turned ? p.crossEdge(c + 1) : p.crossEdge(c);
    for (let a = -1; a <= last; a++) {
      const u0 = a < 0 ? p.u0 : p.aisleEdge(a) + p.aisle;
      const u1 = a === last ? p.u1 : p.aisleEdge(a + 1);
      if (u1 <= u0 || v1 <= v0) continue;
      const slab = (from: number, to: number) => {
        if (p.turned) ctx.fillRect(v0, from, v1 - v0, to - from);
        else ctx.fillRect(from, v0, to - from, v1 - v0);
      };
      ctx.fillStyle = css(theme.rack);
      if (a >= 0 && a < last) {
        const [to, from] = rackSplit(u0, u1, p.dpr);
        slab(u0, to);
        slab(from, u1);
      } else slab(u0, u1);
    }
  }
}

/**
 * Where the picks are: racks move a little towards the ink the more was
 * picked from them, darker by day and lighter by night. Kept far below the bands, it is the ground they lie on.
 * It covers the whole log and never moves, so it is drawn once per size and theme.
 */
function heatLayer(shift: Shift, p: Projection, theme: Theme): HTMLCanvasElement {
  const key = `${theme.ink}|${theme.rack}`;
  const old = heatLayers.get(p);
  if (old && old.shift === shift && old.key === key) return old.canvas;
  const canvas = document.createElement("canvas");
  canvas.width = p.w;
  canvas.height = p.h;
  const ctx = canvas.getContext("2d")!;
  const top = isDark(theme) ? 0.3 : 0.32;
  for (const { x, y, w, h, heat } of rackCells(shift, p)) {
    ctx.fillStyle = css(flow(theme), top * heat);
    ctx.fillRect(x, y, w, h);
  }
  heatLayers.set(p, { shift, key, canvas });
  return canvas;
}
const heatLayers = new WeakMap<Projection, { shift: Shift; key: string; canvas: HTMLCanvasElement }>();

export function drawLabels(ctx: Ctx, p: Projection, theme: Theme, text: PlanText, hover: number | null) {
  const { layout, dpr } = p;
  const size = NAME_PX * dpr;
  const off = 7 * dpr;
  const centre = (a: number) => p.aisleEdge(a) + p.aisle / 2;
  ctx.textBaseline = "alphabetic";
  const width = (s: string) => (p.turned ? size * 0.8 : ctx.measureText(s).width);
  /** Text beside the front or the back of the plan, level with `mid`. */
  const put = (s: string, mid: number, where: "front" | "back") => {
    const front = where === "front";
    if (p.turned) {
      ctx.textAlign = front ? "right" : "left";
      ctx.fillText(s, front ? p.v0 - off : p.v1 + off, mid + size * 0.36);
    } else {
      const w = width(s);
      ctx.textAlign = "center";
      ctx.fillText(s, Math.min(Math.max(mid, w / 2), p.w - w / 2), front ? p.v0 + off + size * 0.72 : p.v1 - off);
    }
  };

  ctx.font = `400 ${size}px ${text.font}`;
  ctx.fillStyle = css(theme.ink);
  if (p.turned) put(text.door, centre(layout.depotAisle), "front");
  else {
    // The label starts where the door's square starts.
    ctx.textAlign = "left";
    ctx.fillText(text.door, doorBox(p).x, p.v0 + off + size * 0.72);
  }

  const names = text.aisleNames?.slice(0, layout.aisles) ?? [];
  if (!names.length) return;
  const gap = 6 * dpr;
  const widest = names.reduce((w, n) => Math.max(w, width(n)), 0);
  const step = [1, 2, 5, 10, 20, 50].find((n) => n * p.pitch >= widest + gap) ?? names.length;
  if (hover !== null && names[hover]) {
    ctx.font = `600 ${size}px ${text.font}`;
    put(names[hover], centre(hover), "back");
  }
  ctx.font = `400 ${size}px ${text.font}`;
  ctx.fillStyle = css(theme.quiet);
  for (let a = 0; a < names.length; a += step) {
    // The hovered name is always shown; the ones it would touch step aside.
    if (hover !== null && Math.abs(a - hover) * p.pitch < widest + gap) continue;
    put(names[a], centre(a), "back");
  }
}

const fill = (ctx: Ctx, colour: string, shapes: number[][]) => {
  ctx.fillStyle = colour;
  ctx.beginPath();
  for (const pts of shapes) {
    if (!pts.length) continue;
    ctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    ctx.closePath();
  }
  ctx.fill();
};

/** The exposure: every walkway's band, flat. `focus` lets it sink into the floor, all in one tone, when one trip is singled out. */
export function drawBands(ctx: Ctx, theme: Theme, bands: Band[], aisles: number, focus: number) {
  // Mixed with the floor rather than see-through, so crossings don't show.
  const sink = focus * (1 - FADED);
  const ink = mixed(flow(theme), theme.floor, sink);
  const red = mixed(mixed(theme.waste, theme.floor, sink), ink, focus);
  const bed = mixed(theme.floor, ink, focus);
  // Cross aisles go over the ends of the aisles that run into them.
  for (const part of [bands.filter((b) => b.line < aisles), bands.filter((b) => b.line >= aisles)]) {
    fill(ctx, css(bed), part.map((b) => b.bed));
    fill(ctx, css(ink), part.map((b) => b.ink));
    fill(ctx, css(red), part.map((b) => b.red));
  }
}

/** A thin line around what was walked. Filled twice rather than stroked, so where walkways meet no line runs through. */
function drawGhosts(ctx: Ctx, theme: Theme, ghosts: Ghost[], strength: number) {
  fill(ctx, css(mixed(theme.floor, theme.rule, strength)), ghosts.map((g) => g.outer));
  fill(ctx, css(theme.floor), ghosts.map((g) => g.inner));
}

function doorBox(p: Projection) {
  const side = doorSide(p.cross, p.dpr);
  const u = p.aisleEdge(p.layout.depotAisle) + p.aisle / 2;
  const v = p.crossEdge(0) + p.cross / 2;
  return { x: Math.round((p.turned ? v : u) - side / 2), y: Math.round((p.turned ? u : v) - side / 2), side };
}

export function drawDoor(ctx: Ctx, p: Projection, theme: Theme) {
  const { x, y, side } = doorBox(p);
  const ring = Math.round(1.5 * p.dpr);
  ctx.fillStyle = css(theme.floor);
  ctx.fillRect(x - ring, y - ring, side + 2 * ring, side + 2 * ring);
  ctx.fillStyle = css(theme.tape);
  ctx.fillRect(x, y, side, side);
}

/** A dot at every place the reading knows about. */
export function drawStops(ctx: Ctx, p: Projection, theme: Theme, stops: Stop[]) {
  const r = Math.max(1 * p.dpr, Math.min(p.aisle * 0.13, 0.3 * p.s, 2.5 * p.dpr));
  ctx.fillStyle = css(theme.ink, 0.72);
  ctx.beginPath();
  const seen = new Set<string>();
  for (const s of stops) {
    const key = `${s.aisle}|${s.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const u = s.aisle * p.layout.aislePitch;
    const x = p.x(u, s.y);
    const y = p.y(u, s.y);
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }
  ctx.fill();
}

/** Pickers under way: a dot, and a short stretch of the way they just came. */
export function drawPickers(
  ctx: Ctx,
  p: Projection,
  theme: Theme,
  shift: Shift,
  view: "walked" | "best",
  t: number,
) {
  const runs = shift[view];
  const { t0 } = shift.trips;
  const end = view === "best" ? shift.trips.bestT1 : shift.trips.t1;
  const { dpr } = p;
  // The more people on the floor, the shorter the tails, or they cover the bands.
  let out = 0;
  for (let k = 0; k < t0.length; k++) if (t0[k] <= t && end[k] > t) out++;
  const crowd = Math.min(1, 14 / Math.max(1, out));
  const tail = Math.max(4, 24 * crowd); // metres
  const heads: number[] = [];
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.beginPath();
  for (let k = 0; k < t0.length; k++) {
    if (t0[k] > t || end[k] <= t) continue;
    let i = currentRun(runs, k, t);
    if (i >= runs.tour[k + 1]) i--;
    if (i < runs.tour[k]) continue;
    const span = runs.t1[i] - runs.t0[i];
    const part = span > 0 ? Math.min(1, Math.max(0, (t - runs.t0[i]) / span)) : 1;
    let at = pickerPoint(shift, view, k, i, part);
    heads.push(p.x(at.u, at.v), p.y(at.u, at.v));
    ctx.moveTo(p.x(at.u, at.v), p.y(at.u, at.v));
    let left = tail;
    while (left > 0 && i >= runs.tour[k]) {
      const from = pickerPoint(shift, view, k, i, 0);
      const d = Math.abs(at.u - from.u) + Math.abs(at.v - from.v);
      const f = d > left ? left / d : 1;
      const u = at.u + (from.u - at.u) * f;
      const v = at.v + (from.v - at.v) * f;
      ctx.lineTo(p.x(u, v), p.y(u, v));
      left -= d;
      i--;
      if (i >= runs.tour[k]) at = pickerPoint(shift, view, k, i, 1);
    }
  }
  // An edge of floor around line and dot keeps them apart from the bands they walk on.
  ctx.lineWidth = 4 * dpr;
  ctx.strokeStyle = css(theme.floor);
  ctx.stroke();
  ctx.lineWidth = 1.5 * dpr;
  ctx.strokeStyle = css(theme.ink);
  ctx.stroke();
  const r = (2.5 + crowd) * dpr;
  for (const [fill, rr] of [
    [theme.floor, r + 1.5 * dpr],
    [theme.ink, r],
  ] as const) {
    ctx.fillStyle = css(fill);
    ctx.beginPath();
    for (let i = 0; i < heads.length; i += 2) {
      ctx.moveTo(heads[i] + rr, heads[i + 1]);
      ctx.arc(heads[i], heads[i + 1], rr, 0, Math.PI * 2);
    }
    ctx.fill();
  }
}

/** With one trip singled out: where its picker is now, on the drawn route. */
function drawOnePicker(ctx: Ctx, p: Projection, theme: Theme, shift: Shift, trip: TripDrawing, view: "walked" | "best", t: number) {
  const k = trip.trip;
  const runs = shift[view];
  const end = (view === "best" ? shift.trips.bestT1 : shift.trips.t1)[k];
  if (shift.trips.t0[k] > t || end <= t || runs.tour[k] === runs.tour[k + 1]) return;
  const i = Math.min(currentRun(runs, k, t), runs.tour[k + 1] - 1);
  const span = runs.t1[i] - runs.t0[i];
  const [x, y] = onRoute(p, shift, trip, view, i, span > 0 ? Math.min(1, Math.max(0, (t - runs.t0[i]) / span)) : 1);
  for (const [colour, r] of [[theme.floor, 7.5], [theme.ink, 5.5]] as const) {
    ctx.fillStyle = css(colour);
    ctx.beginPath();
    ctx.arc(x, y, r * p.dpr, 0, Math.PI * 2);
    ctx.fill();
  }
}

export interface Scene {
  p: Projection;
  theme: Theme;
  text: PlanText;
  hover: number | null;
  stops?: Stop[];
  shift?: Shift;
  bands?: Band[];
  /** What was walked, behind the best order's bands. */
  ghosts?: Ghost[];
  /** Tint the racks by how often they were picked from. */
  tint?: boolean;
  view: "walked" | "best";
  /** 0 the whole shift, 1 one trip singled out. */
  focus: number;
  trip: TripDrawing | null;
  /** From the walked view (0) to the best order (1), and how much of the trip's route is drawn, both 0..1. */
  mix: number;
  reveal: number;
  time: number | null;
  marks?: Mark[];
  marksLinked?: boolean;
}

/** How much of the bands is left when one trip is singled out. */
const FADED = 0.12;

export function drawScene(ctx: Ctx, s: Scene) {
  const { p, theme } = s;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, p.w, p.h);
  drawPlan(ctx, p, theme);
  if (s.shift && s.tint) {
    // Under one trip's numbers the racks calm down as well.
    ctx.globalAlpha = 1 - 0.6 * s.focus;
    ctx.drawImage(heatLayer(s.shift, p, theme), 0, 0);
    ctx.globalAlpha = 1;
  }
  if (s.stops) drawStops(ctx, p, theme, s.stops);
  if (s.ghosts) drawGhosts(ctx, theme, s.ghosts, s.mix * (1 - s.focus));
  if (s.bands) drawBands(ctx, theme, s.bands, p.layout.aisles, s.focus);
  const labels = new Labels(ctx, p, theme, s.text.font);
  const marks = s.marks ?? [];
  placeMarks(p, marks, s.stops ?? [], labels);
  if (s.trip && s.focus > 0) {
    // One route goes before the other comes, so the two are never on the floor together.
    const which = s.mix < 0.5 ? "walked" : "best";
    const box = doorBox(p);
    labels.block(box.x, box.y, box.x + box.side, box.y + box.side);
    ctx.globalAlpha = s.focus * Math.abs(1 - 2 * s.mix);
    drawTrip(ctx, p, theme, labels, s.trip, which, s.reveal);
    ctx.globalAlpha = 1;
  }
  if (s.shift && s.time !== null && s.time < s.shift.span[1]) {
    if (s.trip) drawOnePicker(ctx, p, theme, s.shift, s.trip, s.view, s.time);
    else drawPickers(ctx, p, theme, s.shift, s.view, s.time);
  }
  drawDoor(ctx, p, theme);
  drawMarks(ctx, p, theme, marks, s.marksLinked ?? false);
  labels.draw();
  drawLabels(ctx, p, theme, s.text, s.hover);
}
