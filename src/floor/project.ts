import type { Layout } from "../engine/types";

/**
 * Metres to device pixels. `u` runs across the aisles, `v` along them.
 * Upright: u goes right and v goes up, so the front is at the bottom.
 * Turned (narrow screens): u goes down and v goes right, the front is at the left.
 *
 * Everything that makes an edge is a whole device pixel, and the aisle pitch is
 * a whole number of them, so every aisle and every rack is drawn the same.
 */
export interface Projection {
  layout: Layout;
  dpr: number;
  turned: boolean;
  /** Canvas size, device pixels. */
  w: number;
  h: number;
  /** Pixels per metre along the aisles, and per aisle across them. */
  s: number;
  pitch: number;
  /** Widths of the walking corridors. */
  aisle: number;
  cross: number;
  /** Left (or top) edge of aisle a, and of cross aisle c. */
  aisleEdge(a: number): number;
  crossEdge(c: number): number;
  /** The floor rectangle: outer racks on one axis, outer edges of the cross aisles on the other. v0 is the front. */
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  /** Screen position of a point on the floor, metres. */
  x(u: number, v: number): number;
  y(u: number, v: number): number;
}

export const NAME_PX = 13;

export function project(
  layout: Layout,
  cssWidth: number,
  dpr: number,
  opts: { maxHeight?: number; minHeight?: number; nameWidth?: number; doorWidth?: number } = {},
): Projection {
  const narrow = cssWidth < 640;
  const maxH = (opts.maxHeight ?? (narrow ? 620 : 800)) * dpr;
  const minH = (opts.minHeight ?? 160) * dpr;
  const W = Math.round(cssWidth * dpr);
  const ys = layout.crossAisles;
  const depth = ys[ys.length - 1] - ys[0] + layout.crossAisleWidth;
  const across = layout.aisles * layout.aislePitch;
  // The door's label has the front to itself; aisle names stand along the back, so the two never meet.
  const row = Math.round((NAME_PX + 11) * dpr);
  const front = (turned: boolean) => (turned ? Math.round(((opts.doorWidth ?? 28) + 8) * dpr) : row);
  const back = (turned: boolean) => (!opts.nameWidth ? 0 : turned ? Math.round((opts.nameWidth + 8) * dpr) : row);
  const strips = (turned: boolean) => front(turned) + back(turned);

  const sUp = Math.min(W / across, (maxH - strips(false)) / depth);
  // Turned, the plan is a list of aisles to scroll past, so it may be taller.
  const maxTurned = narrow ? maxH * 1.25 : maxH;
  const sTurned = Math.min((W - strips(true)) / depth, maxTurned / across);
  const turned = sTurned > sUp * (narrow ? 1.12 : 1.5);
  let s = turned ? sTurned : sUp;

  // Whole pixels per aisle. What rounding leaves over goes to the outer racks.
  let pitch = Math.max(1, Math.floor(s * layout.aislePitch));
  if (pitch / layout.aislePitch < s * 0.9) pitch = s * layout.aislePitch;
  s = Math.min(s, (pitch / layout.aislePitch) * 1.03);
  const px = (m: number, min: number) => Math.max(min, Math.round(m * s));
  const aisle = Math.min(px(layout.aisleWidth, 2), Math.max(1, Math.floor(pitch) - 1));
  const cross = px(layout.crossAisleWidth, 3);
  const extent = turned ? maxTurned : W;
  const full = Math.min(extent, Math.ceil(pitch * layout.aisles));
  const fills = !turned && s * across > W * 0.88;
  const span = fills ? W : full;
  const centre0 = Math.round((span - pitch * (layout.aisles - 1)) / 2);
  const half = Math.floor(aisle / 2);

  const runPx = (ys[ys.length - 1] - ys[0]) * s;
  const h = turned ? Math.ceil(span) : Math.max(minH, Math.ceil(runPx + cross) + strips(false));
  const v0 = turned ? front(true) : h - front(false);
  const mid0 = turned ? v0 + cross / 2 : v0 - cross / 2;
  const vAt = (m: number) => (turned ? mid0 + (m - ys[0]) * s : mid0 - (m - ys[0]) * s);
  const uAt = (m: number) => centre0 + (m / layout.aislePitch) * pitch - half + aisle / 2;

  return {
    layout,
    dpr,
    turned,
    w: W,
    h,
    s,
    pitch,
    aisle,
    cross,
    aisleEdge: (a) => Math.round(centre0 + a * pitch) - half,
    crossEdge: (c) => Math.round(vAt(ys[c]) - cross / 2),
    u0: 0,
    u1: span,
    v0,
    v1: turned ? Math.round(vAt(ys[ys.length - 1]) + cross / 2) : Math.round(vAt(ys[ys.length - 1]) - cross / 2),
    x: (u, v) => (turned ? vAt(v) : uAt(u)),
    y: (u, v) => (turned ? uAt(u) : vAt(v)),
  };
}
