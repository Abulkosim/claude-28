import type { Projection } from "./project";
import { css, type Theme } from "./theme";

type Box = [number, number, number, number];

/**
 * Small labels beside the aisles. Each tries the rack to either side and a few
 * nudges along it; one that fits nowhere is left out rather than printed over
 * another. Trip numbers and marks share one of these, so they avoid each other too.
 */
export class Labels {
  private boxes: Box[] = [];
  private soft: Box[] = [];
  private texts: [string, number, number][] = [];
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

  /** The same for a rectangle; always soft. */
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
    this.texts.push([label, best[0], best[1]]);
  }

  /** Print what was placed since the last call. */
  draw() {
    const { ctx, theme, p } = this;
    ctx.font = `600 ${this.size}px ${this.font}`;
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3 * p.dpr;
    ctx.strokeStyle = css(theme.rack);
    for (const [s, x, y] of this.texts) ctx.strokeText(s, x, y);
    ctx.fillStyle = css(theme.ink);
    for (const [s, x, y] of this.texts) ctx.fillText(s, x, y);
    this.texts = [];
  }
}
