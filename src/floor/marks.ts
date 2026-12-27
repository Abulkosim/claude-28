import type { Stop } from "../engine/types";
import type { Projection } from "./project";
import type { Labels } from "./text";
import { css, type Theme } from "./theme";

/** A place on the floor to point at. */
export interface Mark {
  stop: Stop;
  label?: string;
  /** "ink" by default. */
  tone?: "ink" | "tape";
}

const RADIUS = 7;

export function markSpots(p: Projection, marks: Mark[]) {
  return marks.map((m) => {
    const u = m.stop.aisle * p.layout.aislePitch;
    return { ...m, x: p.x(u, m.stop.y), y: p.y(u, m.stop.y) };
  });
}

/** Take the marks' places first, so nothing else is printed there. */
export function placeMarks(p: Projection, marks: Mark[], stops: Stop[], labels: Labels) {
  if (!marks.length) return;
  const u = p.layout.aislePitch;
  for (const s of stops) labels.reserve(p.x(s.aisle * u, s.y), p.y(s.aisle * u, s.y), 2 * p.dpr, true);
  // Nor on the door or the cross aisles, where the widest bands are.
  const { layout } = p;
  const door = layout.depotAisle * u;
  labels.reserve(p.x(door, 0), p.y(door, 0), 7 * p.dpr);
  const far = (layout.aisles - 1) * u;
  const half = p.cross / 2;
  for (const v of layout.crossAisles) {
    const [x0, y0, x1, y1] = [p.x(0, v), p.y(0, v), p.x(far, v), p.y(far, v)];
    if (p.turned) labels.avoid(x0 - half, y0, x1 + half, y1);
    else labels.avoid(x0, y0 - half, x1, y1 + half);
  }
  const spots = markSpots(p, marks);
  for (const { x, y } of spots) labels.reserve(x, y, (RADIUS + 2) * p.dpr);
  for (const { x, y, label } of spots) if (label) labels.place(label, x, y, (RADIUS + 2) * p.dpr);
}

/** Rings, and with `linked` a dashed line from the first mark to the second. */
export function drawMarks(ctx: CanvasRenderingContext2D, p: Projection, theme: Theme, marks: Mark[], linked: boolean) {
  const { dpr } = p;
  const r = RADIUS * dpr;
  const spots = markSpots(p, marks);
  // Each line gets an edge of floor, so it shows on bands and racks alike.
  const twice = (path: () => void, width: number, colour: string, dash: number[] = []) => {
    ctx.lineWidth = (width + 2.5) * dpr;
    ctx.strokeStyle = css(theme.floor);
    ctx.setLineDash([]);
    ctx.beginPath();
    path();
    ctx.stroke();
    ctx.lineWidth = width * dpr;
    ctx.strokeStyle = colour;
    ctx.setLineDash(dash.map((n) => n * dpr));
    ctx.stroke();
    ctx.setLineDash([]);
  };
  ctx.lineCap = "butt";
  if (linked && spots.length >= 2) {
    const [a, b] = spots;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d > 2 * r) {
      const dx = ((b.x - a.x) / d) * r;
      const dy = ((b.y - a.y) / d) * r;
      twice(
        () => {
          ctx.moveTo(a.x + dx, a.y + dy);
          ctx.lineTo(b.x - dx, b.y - dy);
        },
        1.25,
        css(theme.ink),
        [5, 4],
      );
    }
  }
  for (const { x, y, tone } of spots) {
    twice(() => ctx.arc(x, y, r, 0, Math.PI * 2), 2.25, css(tone === "tape" ? theme.tape : theme.ink));
  }
}
