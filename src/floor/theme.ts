export type Rgb = [number, number, number];

export interface Theme {
  floor: Rgb;
  rack: Rgb;
  ink: Rgb;
  quiet: Rgb;
  waste: Rgb;
  tape: Rgb;
}

/** DESIGN.md values, used when the page doesn't define its own. */
const DAY: Theme = {
  floor: [0xe3, 0xe4, 0xe0],
  rack: [0xc9, 0xcb, 0xc5],
  ink: [0x14, 0x17, 0x1a],
  quiet: [0x56, 0x5c, 0x61],
  waste: [0xc8, 0x14, 0x1e],
  tape: [0xe2, 0xb4, 0x00],
};
const NIGHT: Theme = {
  floor: [0x1a, 0x1c, 0x1e],
  rack: [0x2a, 0x2d, 0x30],
  ink: [0xec, 0xee, 0xea],
  quiet: [0xa2, 0xa8, 0xac],
  waste: [0xff, 0x53, 0x47],
  tape: [0xf2, 0xc2, 0x00],
};
export const THEMES = { day: DAY, night: NIGHT };

export const css = ([r, g, b]: Rgb, a = 1) => `rgba(${r},${g},${b},${a})`;

let probe: CanvasRenderingContext2D | null = null;
/** Any CSS colour to numbers, by letting a canvas pixel resolve it. */
function parse(value: string, fallback: Rgb): Rgb {
  if (!value || !CSS.supports("color", value)) return fallback;
  if (!probe) {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    probe = c.getContext("2d", { willReadFrequently: true });
  }
  if (!probe) return fallback;
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = value;
  probe.fillRect(0, 0, 1, 1);
  const d = probe.getImageData(0, 0, 1, 1).data;
  return d[3] === 255 ? [d[0], d[1], d[2]] : fallback;
}

export function readTheme(el: Element): Theme {
  const style = getComputedStyle(el);
  const out = {} as Theme;
  for (const key of Object.keys(DAY) as (keyof Theme)[]) {
    out[key] = parse(style.getPropertyValue(`--${key}`).trim(), DAY[key]);
  }
  return out;
}

export function readFont(el: Element): string {
  const style = getComputedStyle(el);
  return style.getPropertyValue("--font-sans").trim() || style.fontFamily || "sans-serif";
}
