import type { FloorLabels } from "./Floor";
import { textWidths } from "./Floor";
import { project } from "./project";
import { drawScene } from "./scene";
import type { Shift } from "./shift";
import { readFont, THEMES } from "./theme";
import { Bands } from "./bands";

/** A still image of the finished exposure for the printed report. `width` is in CSS pixels; the picture has twice as many. */
export function renderStill(
  shift: Shift,
  opts: {
    view: "walked" | "best";
    width: number;
    /** Tallest the picture may be, in CSS pixels. The plan shrinks to fit, as on the page. */
    maxHeight?: number;
    theme: "day" | "night";
    aisleNames?: string[];
    labels: FloorLabels;
  },
): string {
  const { view, width, aisleNames, labels } = opts;
  const theme = THEMES[opts.theme];
  const font = readFont(document.documentElement);
  const p = project(shift.layout, width, 2, { maxHeight: opts.maxHeight, ...textWidths(aisleNames, labels.door, font) });
  const canvas = document.createElement("canvas");
  canvas.width = p.w;
  canvas.height = p.h;
  const bands = new Bands(shift);
  const mix = view === "best" ? 1 : 0;
  drawScene(canvas.getContext("2d")!, {
    p,
    theme,
    text: { door: labels.door, aisleNames, font },
    hover: null,
    shift,
    bands: bands.at(Infinity, mix, p),
    ghosts: mix ? bands.ghosts(Infinity, p) : undefined,
    mix,
    reveal: 1,
    view,
    focus: 0,
    trip: null,
    time: null,
  });
  return canvas.toDataURL("image/png");
}
