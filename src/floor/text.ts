import type { Projection } from "./project";
import { css, type Rgb, type Theme } from "./theme";

type Box = [number, number, number, number];

/**
 * Small labels beside the aisles. Each tries the rack to either side and a few
 * nudges along it; one that fits nowhere is left out rather than printed over
 * another. Trip numbers and marks share one of these, so they avoid each other too.
 */
export class Labels {
  private boxes: Box[] = [];
  private soft: Box[] = [];
  private lines: Box[] = [];
  private texts: [string, number, number, Rgb, Rgb][] = [];
  private size: number;

  constructor(
    private ctx: CanvasRenderingContext2D,
    private p: Projection,
    private theme: Theme,
    private font: string,
  ) {
    this.size = 13 * p.dpr;
  }

  /** Keep labels off a spot, or with `soft` only off it when there is another place. */
  reserve(x: number, y: number, r: number, soft = false) {
    (soft ? this.soft : this.boxes).push([x - r, y - r, x + r, y + r]);
  }

  /** The same for a rectangle, never printed on. */
  block(x0: number, y0: number, x1: number, y1: number) {
    this.boxes.push([x0, y0, x1, y1]);
  }

  /** A drawn line. Labels beside dots keep off it where they can. */
  line(x0: number, y0: number, x1: number, y1: number) {
    this.lines.push([x0, y0, x1, y1]);
  }

  /** What is placed so far, to go `back` to when a set of labels doesn't work out. */
  keep(): [number, number] {
    return [this.boxes.length, this.texts.length];
  }
  back([boxes, texts]: [number, number]) {
    this.boxes.length = boxes;
    this.texts.length = texts;
  }

  /**
   * A label right beside a dot of radius r, or nowhere (false): a number that
   * has wandered off is read with the wrong dot. `shown` false keeps its place
   * without printing it, so numbers don't jump while a route is being drawn.
   * `over` lets it cross drawn lines; `side` points the way it has to be, seen from the dot.
   */
  beside(
    label: string,
    x: number,
    y: number,
    r: number,
    { shown = true, over = false, colour = this.theme.ink, side }: { shown?: boolean; over?: boolean; colour?: Rgb; side?: [number, number] } = {},
  ): boolean {
    const { ctx, p, size } = this;
    const { dpr } = p;
    ctx.font = `600 ${size}px ${this.font}`;
    const w = ctx.measureText(label).width;
    const cap = size * 0.72;
    const [u0, v0] = [p.u0, Math.min(p.v0, p.v1)];
    const [u1, v1] = [p.u1, Math.max(p.v0, p.v1)];
    const [left, top, right, bottom] = p.turned ? [v0, u0, v1, u1] : [u0, v0, u1, v1];
    const hits = (box: Box) => (o: Box) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1];
    for (const gap of [3.5, 5.5]) {
      const g = r + gap * dpr;
      const near = r + 1.5 * dpr;
      const sides = [
        [x + g, y + cap / 2],
        [x - g - w, y + cap / 2],
      ];
      const ends = [
        [x - w / 2, y - g],
        [x - w / 2, y + g + cap],
      ];
      const corners = [
        [x + near, y - near],
        [x + near, y + near + cap],
        [x - near - w, y - near],
        [x - near - w, y + near + cap],
      ];
      for (const [tx, ty] of p.turned ? [...ends, ...corners, ...sides] : [...sides, ...corners, ...ends]) {
        const box: Box = [tx, ty - cap, tx + w, ty];
        if (side && (tx + w / 2 - x) * side[0] + (ty - cap / 2 - y) * side[1] <= r) continue;
        if (box[0] < left || box[1] < top || box[2] > right || box[3] > bottom) continue;
        if (this.boxes.some(hits(box)) || (!over && this.lines.some(hits(box)))) continue;
        this.boxes.push([box[0] - 2 * dpr, box[1] - 2 * dpr, box[2] + 2 * dpr, box[3] + 2 * dpr]);
        if (shown) this.texts.push([label, tx, ty, this.ground((box[0] + box[2]) / 2, (box[1] + box[3]) / 2), colour]);
        return true;
      }
    }
    return false;
  }

  /** What is under a spot between the cross aisles: a walkway or a rack. */
  private ground(x: number, y: number): Rgb {
    const { p, theme } = this;
    const u = p.turned ? y : x;
    const a = Math.round((u - p.aisleEdge(0) - p.aisle / 2) / p.pitch);
    return Math.abs(u - p.aisleEdge(a) - p.aisle / 2) < p.aisle / 2 ? theme.floor : theme.rack;
  }

  /** The same as `reserve` for a rectangle; always soft. */
  avoid(x0: number, y0: number, x1: number, y1: number) {
    this.soft.push([Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]);
  }

  /** `x`, `y`: middle of the aisle, level with what the label belongs to. `clear`: room to leave around that point. */
  place(label: string, x: number, y: number, clear = 0) {
    const { ctx, p, size } = this;
    const { dpr } = p;
    ctx.font = `600 ${size}px ${this.font}`;
    const w = ctx.measureText(label).width;
    const cap = size * 0.72;
    const pad = 1.5 * dpr;
    const side = Math.max(p.aisle / 2 + 4 * dpr, clear + 2 * dpr);
    const near = p.turned
      ? // Beside the aisle means above or below it here.
        [0, 6, -6, 12, -12, 20, -20, 30, -30].flatMap((k) => [
          [x - w / 2 + k * dpr, y - side],
          [x - w / 2 + k * dpr, y + side + cap],
        ])
      : [0, 5, -5, 10, -10, 15, -15].flatMap((k) => [
          [x + side, y + cap / 2 + k * dpr],
          [x - side - w, y + cap / 2 + k * dpr],
        ]);
    const boxAt = ([tx, ty]: number[]): Box => [tx - pad, ty - cap - pad, tx + w + pad, ty + pad];
    const meets = (b: Box) => (o: Box) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1];
    const free = near.filter((at) => {
      const b = boxAt(at);
      return b[0] >= 0 && b[1] >= 0 && b[2] <= p.w && b[3] <= p.h && !this.boxes.some(meets(b));
    });
    const best = free.find((at) => !this.soft.some(meets(boxAt(at)))) ?? free[0];
    if (!best) return;
    this.boxes.push(boxAt(best));
    this.texts.push([label, best[0], best[1], this.theme.rack, this.theme.ink]);
  }

  /** Print what was placed since the last call. */
  draw() {
    const { ctx, theme, p } = this;
    ctx.font = `600 ${this.size}px ${this.font}`;
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3 * p.dpr;
    for (const [s, x, y, ground] of this.texts) {
      ctx.strokeStyle = css(ground);
      ctx.strokeText(s, x, y);
    }
    for (const [s, x, y, , colour] of this.texts) {
      ctx.fillStyle = css(colour);
      ctx.fillText(s, x, y);
    }
    this.texts = [];
  }
}
