import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Layout, Stop } from "../engine/types";
import { NAME_PX, project, type Projection } from "./project";
import { drawScene } from "./scene";
import type { LineMetres, Shift } from "./shift";
import { readFont, readTheme, type Theme } from "./theme";
import { layTrip, type TripDrawing } from "./trip";
import { Bands } from "./bands";
import type { Mark } from "./marks";

export interface FloorLabels {
  door: string;
  aisle: string;
  timesWalked: (n: number) => string;
  /**
   * Hover read-out for an aisle the best order enters fewer times: how often it
   * was walked and how many of those were extra, e.g. "walked 312 times, 41
   * more than the best order needs". Left out, `timesWalked` is used.
   */
  timesWalkedExtra?: (n: number, extra: number) => string;
  /**
   * Hover read-out in metres, used instead of the two above when given. Returns
   * the whole line, e.g. "Aisle I: walked 9.4 km, 1.2 km more than the best
   * order needs". `name` is the aisle's name alone. `extraM` is the red drawn in
   * that aisle: its share of the shift's wasted metres, never negative, and 0 in the best-order view, where `walkedM` is the best order's metres.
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
  onHoverAisle?: (aisle: number | null) => void;
}

const FADE_MS = 200;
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
      : `${plan}. Bands along the walkways show the same ${trips} trips in the best order: ${km(best)} instead of ${km(walked)}.`;
  return `${flow} Racks are tinted by how much was picked from them.${marked}`;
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
  const { shift, stops, aisleNames, view = "walked", time = null, selectedTour = null, labels, className, marks, marksLinked } = props;
  const layout = shift?.layout ?? props.layout;
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ w: number; dpr: number } | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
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
    return project(layout, size.w, size.dpr, textWidths(aisleNames, labels.door, look.font));
  }, [layout, size, look, aisleNames, labels.door]);

  const bands = useMemo(() => (shift ? new Bands(shift) : null), [shift]);
  const chosen = useMemo(
    () => (shift && selectedTour !== null && selectedTour < shift.totals.trips ? layTrip(shift, selectedTour) : null),
    [shift, selectedTour],
  );

  /** What is on the canvas now, kept between draws so changes can fade. */
  const live = useRef({
    mix: view === "best" ? 1 : 0,
    focus: 0,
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
    if (chosen) now.trip = chosen;
    const from = { mix: now.mix, focus: now.focus };
    cancelAnimationFrame(now.frame);
    if ((from.mix === wantMix && from.focus === wantFocus) || calm()) {
      now.mix = wantMix;
      now.focus = wantFocus;
      if (!chosen) now.trip = null;
      draw();
      return;
    }
    // Fades carry on from wherever they are, at a steady rate, even while `time` redraws every frame.
    let last = performance.now();
    const step = (t: number) => {
      const d = Math.max(0, t - last) / FADE_MS;
      last = t;
      const go = (a: number, b: number) => (a < b ? Math.min(b, a + d) : Math.max(b, a - d));
      now.mix = go(now.mix, wantMix);
      now.focus = go(now.focus, wantFocus);
      const more = now.mix !== wantMix || now.focus !== wantFocus;
      if (!more && !chosen) now.trip = null;
      draw();
      if (more) now.frame = requestAnimationFrame(step);
    };
    step(last + 1000 / 60);
    return () => cancelAnimationFrame(now.frame);
  }, [p, look, shift, bands, chosen, view, time, hover?.aisle, stops, aisleNames, labels.door, marks, marksLinked]);

  const point = (e: React.PointerEvent) => {
    if (!p || !layout) return;
    const r = canvas.current!.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const [u, v] = (p.turned ? [y, x] : [x, y]).map((n) => n * p.dpr);
    const a = Math.round((u - p.aisleEdge(0) - p.aisle / 2) / p.pitch);
    const inside = a >= 0 && a < layout.aisles;
    const near = Math.max(p.cross, REACH * p.dpr) / 2;
    const c = layout.crossAisles.findIndex((_, i) => Math.abs(v - p.crossEdge(i) - p.cross / 2) <= near);
    const cross = inside && shift && labels.crossMetres && c >= 0 ? c : null;
    const aisle = inside && cross === null ? a : null;
    if ((hover?.aisle ?? null) !== aisle) props.onHoverAisle?.(aisle);
    setHover(inside ? { aisle, cross, x, y } : null);
  };
  const leave = () => {
    if (hover && hover.aisle !== null) props.onHoverAisle?.(null);
    setHover(null);
  };

  const total = shift?.totals;
  const label = layout
    ? (labels.describe ?? describeInEnglish)({
        aisles: layout.aisles,
        view,
        stops: stops?.length ?? 0,
        marks: marks?.flatMap((m) => m.label ?? []) ?? [],
        shift: total
          ? { walked: total.walked, best: total.best, wasted: total.walked - total.best, trips: total.trips }
          : null,
      })
    : "";
  const cssW = p ? p.w / p.dpr : 0;
  const readOut = () => {
    if (!hover || !shift) return null;
    const wasted = (m: LineMetres, i: number) => (view === "walked" ? m.extra[i] : 0);
    if (hover.cross !== null) {
      const m = shift.crossMetres;
      return labels.crossMetres?.(hover.cross, m[view][hover.cross], wasted(m, hover.cross));
    }
    if (hover.aisle === null) return null;
    const a = hover.aisle;
    const name = aisleNames?.[a] ?? String(a + 1);
    if (labels.aisleMetres) return labels.aisleMetres(name, shift.aisleMetres[view][a], wasted(shift.aisleMetres, a));
    const { walked, best } = shift.aisleTraffic;
    const extra = walked[a] - best[a];
    return (
      <>
        <span style={{ fontWeight: 600 }}>
          {labels.aisle} {name}
        </span>
        ,{" "}
        {view === "walked" && extra > 0 && labels.timesWalkedExtra
          ? labels.timesWalkedExtra(walked[a], extra)
          : labels.timesWalked(shift.aisleTraffic[view][a])}
      </>
    );
  };

  // Beside the pointer, on the side with more room, and never past the edge of the drawing.
  const readout = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = readout.current;
    if (!el || !hover) return;
    const wide = el.offsetWidth;
    const left = hover.x > cssW / 2 ? hover.x - wide - 14 : hover.x + 14;
    const above = hover.y - el.offsetHeight - 10;
    el.style.left = `${Math.round(Math.max(0, Math.min(left, cssW - wide)))}px`;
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
        onPointerLeave={(e) => e.pointerType !== "touch" && leave()}
      />
      {hover && shift && (
        <div
          ref={readout}
          aria-hidden
          style={{
            position: "absolute",
            width: "max-content",
            maxWidth: cssW,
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
          {readOut()}
        </div>
      )}
    </div>
  );
}
