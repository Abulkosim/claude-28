import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Layout, Stop } from "../engine/types";
import { NAME_PX, project, type Projection } from "./project";
import { drawScene } from "./scene";
import type { Shift } from "./shift";
import { readFont, readTheme, type Theme } from "./theme";
import { layTrip, type TripDrawing } from "./trip";
import { Bands } from "./bands";
import type { Mark } from "./marks";

export interface FloorLabels {
  door: string;
  aisle: string;
  /** An aisle with its name, for languages where the name comes first. Default: `aisle` then the name. */
  aisleNamed?: (name: string) => string;
  timesWalked: (n: number) => string;
  /**
   * Hover read-out for an aisle the best order enters fewer times: how often it
   * was walked and how many of those were extra, e.g. "walked 312 times, 41
   * more than the best order needs". Left out, `timesWalked` is used. Both are
   * for the whole shift, so during the replay only the aisle's name is shown.
   */
  timesWalkedExtra?: (n: number, extra: number) => string;
  /**
   * Hover read-out in metres, used instead of the two above when given. Returns
   * the whole line, e.g. "Aisle I: walked 9.4 km, 1.2 km more than the best
   * order needs". `name` is the aisle's name alone. `extraM` is the red drawn in
   * that aisle: its share of the shift's wasted metres, never negative, and 0 in the best-order view, where `walkedM` is the best order's metres.
   * During the replay both are the figures so far.
   */
  aisleMetres?: (name: string, walkedM: number, extraM: number) => string;
  /** The same for a cross aisle; 0 is the front one. Left out, cross aisles have no read-out of their own. */
  crossMetres?: (index: number, walkedM: number, extraM: number) => string;
  /**
   * The sentence a screen reader gets for the drawing, in the page's language.
   * Metres are for the whole shift. Left out, it is said in English.
   */
  describe?: (d: FloorDescription) => string;
}

export interface FloorDescription {
  aisles: number;
  view: "walked" | "best";
  /** Metres and trips; null when only a layout is drawn. */
  shift: { walked: number; best: number; wasted: number; trips: number } | null;
  stops: number;
  /** Whether racks are tinted by how much was picked from them. */
  tint: boolean;
  /** Labels of the marked places, in order. */
  marks: string[];
}

export interface FloorProps {
  shift?: Shift;
  layout?: Layout;
  stops?: Stop[];
  aisleNames?: string[];
  view?: "walked" | "best";
  time?: number | null;
  selectedTour?: number | null;
  labels: FloorLabels;
  className?: string;
  /** Places to point at, with a ring and an optional short label. */
  marks?: Mark[];
  /** Join the first two marks with a dashed line, for the two ends of a swap. */
  marksLinked?: boolean;
  /** Tint every rack beside a stop by how often it was picked from. Off by default. */
  tint?: boolean;
  /** Tallest the drawing may be, CSS pixels. The plan shrinks to fit and keeps to the left. */
  maxHeight?: number;
  /** The size the drawing takes, CSS pixels: on the first layout and whenever it changes. */
  onSize?: (size: { width: number; height: number }) => void;
  onHoverAisle?: (aisle: number | null) => void;
}

const FADE_MS = 200;
/** A trip that has just been chosen draws itself, once. */
const REVEAL_MS = 350;
/** Smallest target for a finger or pointer on a thin cross aisle, CSS pixels. */
const REACH = 16;

/** What the pointer is on: an aisle or a cross aisle, never both. */
interface Hover {
  aisle: number | null;
  cross: number | null;
  x: number;
  y: number;
}

function describeInEnglish(d: FloorDescription): string {
  const plan = `Floor plan of a warehouse with ${d.aisles} aisles`;
  const marked = d.marks.length ? ` Marked: ${d.marks.join(", ")}.` : "";
  if (!d.shift) return (d.stops ? `${plan} and ${d.stops} pick locations.` : `${plan}.`) + marked;
  const km = (m: number) => `${(m / 1000).toFixed(1)} km`;
  const { walked, best, wasted, trips } = d.shift;
  const flow =
    d.view === "walked"
      ? `${plan}. Bands along the walkways are as wide as the traffic of ${trips} trips. The shift walked ${km(walked)}; ${km(wasted)} of it, in red, was not needed.`
      : `${plan}. Bands along the walkways show the same ${trips} trips in the best order: ${km(best)} instead of ${km(walked)}. A thin line shows the width that was walked.`;
  return `${flow}${d.tint ? " Racks are tinted by how much was picked from them." : ""}${marked}`;
}

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Redraw when the page changes colours or the font arrives. */
function useThemeStamp(): number {
  const [stamp, set] = useState(0);
  useEffect(() => {
    const bump = () => set((n) => n + 1);
    const seen = new MutationObserver(bump);
    seen.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class", "style"] });
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", bump);
    document.fonts.addEventListener("loadingdone", bump);
    return () => {
      seen.disconnect();
      scheme.removeEventListener("change", bump);
      document.fonts.removeEventListener("loadingdone", bump);
    };
  }, []);
  return stamp;
}

/** Room the labels need beside a turned plan, CSS pixels. */
export function textWidths(names: string[] | undefined, door: string, font: string) {
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = `600 ${NAME_PX}px ${font}`;
  const width = (s: string) => Math.ceil(ctx.measureText(s).width);
  return { doorWidth: width(door), nameWidth: Math.max(0, ...(names ?? []).map(width)) };
}

export function Floor(props: FloorProps) {
  const { shift, stops, aisleNames, view = "walked", time = null, selectedTour = null, labels, className, marks, marksLinked, tint = false, maxHeight, onSize } = props;
  const layout = shift?.layout ?? props.layout;
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ w: number; dpr: number } | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  /** What a screen reader is told after a key press. Not kept up during the replay, or it would never stop talking. */
  const [spoken, setSpoken] = useState<ReactNode>(null);
  const stamp = useThemeStamp();

  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => {
      const w = el.clientWidth;
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      if (w > 0) setSize((s) => (s && s.w === w && s.dpr === dpr ? s : { w, dpr }));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const look = useMemo<{ theme: Theme; font: string } | null>(
    () => (box.current ? { theme: readTheme(box.current), font: readFont(box.current) } : null),
    // `size` is here because the first render has no element to read from.
    [stamp, size],
  );
  const p = useMemo<Projection | null>(() => {
    if (!layout || !size || !look) return null;
    return project(layout, size.w, size.dpr, { maxHeight, ...textWidths(aisleNames, labels.door, look.font) });
  }, [layout, size, look, aisleNames, labels.door, maxHeight]);

  const cssW = p ? p.w / p.dpr : 0;
  const cssH = p ? p.h / p.dpr : 0;
  const tell = useRef(onSize);
  tell.current = onSize;
  useLayoutEffect(() => {
    if (cssW) tell.current?.({ width: cssW, height: cssH });
  }, [cssW, cssH]);

  const bands = useMemo(() => (shift ? new Bands(shift) : null), [shift]);
  const chosen = useMemo(
    () => (shift && selectedTour !== null && selectedTour < shift.totals.trips ? layTrip(shift, selectedTour) : null),
    [shift, selectedTour],
  );

  /** What is on the canvas now, kept between draws so changes can fade. */
  const live = useRef({
    mix: view === "best" ? 1 : 0,
    focus: 0,
    reveal: 1,
    trip: null as TripDrawing | null,
    frame: 0,
  });

  useLayoutEffect(() => {
    if (!p || !look || !canvas.current) return;
    const el = canvas.current;
    if (el.width !== p.w || el.height !== p.h) {
      el.width = p.w;
      el.height = p.h;
    }
    const ctx = el.getContext("2d")!;
    const now = live.current;

    const draw = () => {
      drawScene(ctx, {
        p,
        theme: look.theme,
        text: { door: labels.door, aisleNames, font: look.font },
        hover: hover?.aisle ?? null,
        stops: shift ? undefined : stops,
        shift,
        bands: bands?.at(time ?? Infinity, now.mix, p),
        ghosts: now.mix > 0 && now.focus < 1 ? bands?.ghosts(time ?? Infinity, p) : undefined,
        tint,
        mix: now.mix,
        reveal: 1 - (1 - now.reveal) ** 3,
        view,
        focus: now.focus,
        trip: now.trip,
        time,
        marks,
        marksLinked,
      });
    };

    const wantMix = view === "best" ? 1 : 0;
    const wantFocus = chosen ? 1 : 0;
    if (chosen && now.trip !== chosen) {
      now.trip = chosen;
      now.reveal = 0;
    }
    const settled = () => now.mix === wantMix && now.focus === wantFocus && now.reveal === 1;
    cancelAnimationFrame(now.frame);
    if (settled() || calm()) {
      now.mix = wantMix;
      now.focus = wantFocus;
      now.reveal = 1;
      if (!chosen) now.trip = null;
      draw();
      return;
    }
    // Fades carry on from wherever they are, at a steady rate, even while `time` redraws every frame.
    let last = performance.now();
    const step = (t: number) => {
      const ms = Math.max(0, t - last);
      const d = ms / FADE_MS;
      last = t;
      const go = (a: number, b: number) => (a < b ? Math.min(b, a + d) : Math.max(b, a - d));
      now.mix = go(now.mix, wantMix);
      now.focus = go(now.focus, wantFocus);
      now.reveal = Math.min(1, now.reveal + ms / REVEAL_MS);
      const more = !settled();
      if (!more && !chosen) now.trip = null;
      draw();
      if (more) now.frame = requestAnimationFrame(step);
    };
    step(last + 1000 / 60);
    return () => cancelAnimationFrame(now.frame);
  }, [p, look, shift, bands, chosen, view, time, hover?.aisle, stops, aisleNames, labels.door, marks, marksLinked, tint]);

  const show = (next: Hover | null) => {
    if ((hover?.aisle ?? null) !== (next?.aisle ?? null)) props.onHoverAisle?.(next?.aisle ?? null);
    setHover(next);
    setSpoken(null);
  };
  const point = (e: React.PointerEvent) => {
    if (!p || !layout) return;
    const r = canvas.current!.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const [u, v] = (p.turned ? [y, x] : [x, y]).map((n) => n * p.dpr);
    const a = Math.round((u - p.aisleEdge(0) - p.aisle / 2) / p.pitch);
    const near = Math.max(p.cross, REACH * p.dpr) / 2;
    const over = (near * 2 - p.cross) / 2;
    const inside = a >= 0 && a < layout.aisles && v >= Math.min(p.v0, p.v1) - over && v <= Math.max(p.v0, p.v1) + over;
    const c = layout.crossAisles.findIndex((_, i) => Math.abs(v - p.crossEdge(i) - p.cross / 2) <= near);
    const cross = inside && shift && labels.crossMetres && c >= 0 ? c : null;
    show(inside ? { aisle: cross === null ? a : null, cross, x, y } : null);
  };

  /** Arrow keys walk through the aisles and on to the cross aisles. */
  const key = (e: React.KeyboardEvent) => {
    const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!by || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !p || !layout || !shift) return;
    e.preventDefault();
    const n = layout.aisles;
    const count = n + (labels.crossMetres ? layout.crossAisles.length : 0);
    const at = hover ? (hover.aisle ?? n + hover.cross!) : by > 0 ? -1 : count;
    const to = Math.min(count - 1, Math.max(0, at + by));
    const cross = to < n ? null : to - n;
    const u = cross === null ? p.aisleEdge(to) + p.aisle / 2 : (p.u0 + p.u1) / 2;
    const v = cross === null ? (p.v0 + p.v1) / 2 : p.crossEdge(cross) + p.cross / 2;
    const [x, y] = (p.turned ? [v, u] : [u, v]).map((d) => d / p.dpr);
    const next = { aisle: cross === null ? to : null, cross, x, y };
    show(next);
    setSpoken(readOut(next));
  };

  // A finger leaves no hover behind to end, so anything else the person does ends it.
  const dismiss = useRef(() => {});
  dismiss.current = () => show(null);
  const shown = hover !== null;
  useEffect(() => {
    if (!shown) return;
    const clear = () => dismiss.current();
    const elsewhere = (e: Event) => e.target !== canvas.current && clear();
    // The space bar starts the replay from anywhere on the page.
    const typed = (e: KeyboardEvent) => (e.key === "Escape" || e.key === " ") && clear();
    document.addEventListener("pointerdown", elsewhere, true);
    document.addEventListener("keydown", typed);
    window.addEventListener("scroll", clear, { capture: true, passive: true });
    return () => {
      document.removeEventListener("pointerdown", elsewhere, true);
      document.removeEventListener("keydown", typed);
      window.removeEventListener("scroll", clear, { capture: true });
    };
  }, [shown]);

  const total = shift?.totals;
  const label = layout
    ? (labels.describe ?? describeInEnglish)({
        aisles: layout.aisles,
        view,
        stops: stops?.length ?? 0,
        tint,
        marks: marks?.flatMap((m) => m.label ?? []) ?? [],
        shift: total
          ? { walked: total.walked, best: total.best, wasted: total.walked - total.best, trips: total.trips }
          : null,
      })
    : "";
  const readOut = (h: Hover) => {
    if (!shift || !bands) return null;
    const replaying = time !== null && time < shift.span[1];
    const { aisle, cross } = bands.metres(view, replaying ? time : null);
    if (h.cross !== null) return labels.crossMetres?.(h.cross, cross.metres[h.cross], cross.wasted[h.cross]);
    const a = h.aisle!;
    const name = aisleNames?.[a] ?? String(a + 1);
    if (labels.aisleMetres) return labels.aisleMetres(name, aisle.metres[a], aisle.wasted[a]);
    const { walked, best } = shift.aisleTraffic;
    const extra = walked[a] - best[a];
    const times = () =>
      view === "walked" && extra > 0 && labels.timesWalkedExtra
        ? labels.timesWalkedExtra(walked[a], extra)
        : labels.timesWalked(shift.aisleTraffic[view][a]);
    return (
      <>
        <span style={{ fontWeight: 600 }}>{labels.aisleNamed ? labels.aisleNamed(name) : `${labels.aisle} ${name}`}</span>
        {!replaying && <>, {times()}</>}
      </>
    );
  };

  // Beside the pointer, on the side with more room, and never past the edge of the page column.
  const room = size?.w ?? 0;
  const readout = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = readout.current;
    if (!el || !hover) return;
    const wide = el.offsetWidth;
    const left = hover.x > room / 2 ? hover.x - wide - 14 : hover.x + 14;
    const above = hover.y - el.offsetHeight - 10;
    el.style.left = `${Math.round(Math.max(0, Math.min(left, room - wide)))}px`;
    el.style.top = `${Math.round(above < 0 ? hover.y + 14 : above)}px`;
  });

  return (
    <div
      ref={box}
      className={className}
      style={{ position: "relative", width: "100%", height: p ? p.h / p.dpr : undefined }}
    >
      <canvas
        ref={canvas}
        role="img"
        aria-label={label}
        style={{ display: "block", width: cssW || "100%", height: p ? p.h / p.dpr : undefined }}
        onPointerMove={point}
        onPointerDown={point}
        onPointerLeave={(e) => e.pointerType !== "touch" && show(null)}
        tabIndex={shift ? 0 : undefined}
        onKeyDown={key}
        onBlur={() => hover && show(null)}
      />
      <div
        aria-live="polite"
        style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" }}
      >
        {spoken}
      </div>
      {hover && shift && (
        <div
          ref={readout}
          aria-hidden
          style={{
            position: "absolute",
            width: "max-content",
            maxWidth: room,
            padding: "5px 9px",
            borderRadius: 6,
            background: "var(--lift, #F1F2EF)",
            color: "var(--ink, #14171A)",
            fontSize: 13,
            lineHeight: "18px",
            fontVariantNumeric: "tabular-nums",
            pointerEvents: "none",
          }}
        >
          {readOut(hover)}
        </div>
      )}
    </div>
  );
}
