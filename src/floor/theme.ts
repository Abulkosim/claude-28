export type Rgb = [number, number, number];

export interface Theme {
  floor: Rgb;
  rack: Rgb;
  ink: Rgb;
  quiet: Rgb;
  waste: Rgb;
  tape: Rgb;
  /** --rule as it looks on the floor. */
  rule: Rgb;
}

export const mixed = (a: Rgb, b: Rgb, t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t)) as Rgb;

/** DESIGN.md values, used when the page doesn't define its own. */
const DAY: Theme = {
  floor: [0xe3, 0xe4, 0xe0],
  rack: [0xc9, 0xcb, 0xc5],
  ink: [0x14, 0x17, 0x1a],
  quiet: [0x56, 0x5c, 0x61],
  waste: [0xc8, 0x14, 0x1e],
  tape: [0xe2, 0xb4, 0x00],
  rule: [0xc6, 0xc7, 0xc4],
};
const NIGHT: Theme = {
  floor: [0x1a, 0x1c, 0x1e],
  rack: [0x2a, 0x2d, 0x30],
  ink: [0xec, 0xee, 0xea],
  quiet: [0xa2, 0xa8, 0xac],
  waste: [0xff, 0x53, 0x47],
  tape: [0xf2, 0xc2, 0x00],
  rule: [0x3c, 0x3e, 0x3f],
};
export const THEMES = { day: DAY, night: NIGHT };

export const isDark = (t: Theme) => t.floor[0] + t.floor[1] + t.floor[2] < 384;

/**
 * What the bands are drawn in. By day a large flat area in full ink is heavier
 * than the text, so it gives a little. By night it is lamplight: as bright as
 * the text and a touch warm.
 */
export function flow(t: Theme): Rgb {
  if (!isDark(t)) return mixed(t.ink, t.floor, 0.08);
  const [r, g, b] = t.ink;
  return [Math.min(255, r + 4), g, b - 8];
}

export const css = ([r, g, b]: Rgb, a = 1) => `rgba(${r},${g},${b},${a})`;

let probe: CanvasRenderingContext2D | null = null;
/** Any CSS colour to numbers, by letting a canvas pixel resolve it. */
function parse(value: string, fallback: Rgb, on?: Rgb): Rgb {
  if (!value || !CSS.supports("color", value)) return fallback;
  if (!probe) {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    probe = c.getContext("2d", { willReadFrequently: true });
  }
  if (!probe) return fallback;
  probe.clearRect(0, 0, 1, 1);
  if (on) {
    probe.fillStyle = css(on);
    probe.fillRect(0, 0, 1, 1);
  }
  probe.fillStyle = value;
  probe.fillRect(0, 0, 1, 1);
  const d = probe.getImageData(0, 0, 1, 1).data;
  return d[3] === 255 ? [d[0], d[1], d[2]] : fallback;
}

export function readTheme(el: Element): Theme {
  const style = getComputedStyle(el);
  const out = {} as Theme;
  for (const key of Object.keys(DAY) as (keyof Theme)[]) {
    out[key] = parse(style.getPropertyValue(`--${key}`).trim(), DAY[key], key === "rule" ? out.floor : undefined);
  }
  return out;
}

export function readFont(el: Element): string {
  const style = getComputedStyle(el);
  return style.getPropertyValue("--font-sans").trim() || style.fontFamily || "sans-serif";
}
