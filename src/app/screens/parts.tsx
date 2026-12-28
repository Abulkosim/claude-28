import { useMemo, type ReactNode } from "react";
import { Floor, hasDates, type Counted, type FloorLabels, type Mark, type Preview } from "../data";
import { NB, type Quantity } from "../format";
import { fill, useT, type Dict } from "../i18n";
import type { FloorParams } from "../../engine/types";
import { assumed, grainOf, isNothing, mostRate, said, unitFor, USUAL, worth, type Assumptions } from "../money";
import { CURRENCIES, useStore } from "../store";
import { cn } from "../ui/cn";
import { NumberField } from "../ui/number-field";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Select } from "../ui/select";

/** A number with its unit at two thirds of its size. Never breaks between the two. */
export function Qty({ q, sign, className, unitClass }: { q: Quantity; sign?: string; className?: string; unitClass?: string }) {
  return (
    <span className={cn("whitespace-nowrap", className)}>
      {sign}
      {q.value}
      <span className={cn("unit", unitClass)}>{q.unit}</span>
    </span>
  );
}

/** Holds the width of its widest content, so nothing moves while the number changes. */
export function Hold({ widest, children, className }: { widest: ReactNode; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-grid", className)}>
      <span className="invisible col-start-1 row-start-1" aria-hidden>
        {widest}
      </span>
      <span className="col-start-1 row-start-1">{children}</span>
    </span>
  );
}

/** A value inside a sentence that opens its editor. `say` is the bare value: inside a sentence the words are bent to fit it. */
export function Editable({ label, value, say, children }: { label: string; value: string; say?: string; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger className="editable relative rounded-[2px] text-ink pointer-coarse:before:absolute pointer-coarse:before:-inset-x-2 pointer-coarse:before:-inset-y-3" aria-label={`${label}: ${say ?? value}`}>
        {value}
      </PopoverTrigger>
      <PopoverContent>{children}</PopoverContent>
    </Popover>
  );
}

export function Field({ label, note, htmlFor, children, className }: { label: string; note?: string; htmlFor?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-h-10 items-center justify-between gap-4", className)}>
      <label htmlFor={htmlFor} className="min-w-0 text-sm">
        {label}
        {note && <span className="block text-xs text-quiet">{note}</span>}
      </label>
      {children}
    </div>
  );
}

export function useAssumptions(): Assumptions {
  const own = useStore((s) => s.own);
  const { lang } = useT();
  return useMemo(() => assumed(lang, own), [lang, own]);
}

export function AssumeFields({ only }: { only?: "speed" | "rate" | "days" }) {
  const { t, f } = useT();
  const a = useAssumptions();
  const assume = useStore((s) => s.assume);
  const width = "w-36 shrink-0";
  return (
    <div className="grid gap-3">
      {(!only || only === "speed") && (
        <Field label={t.assume.speed}>
          <NumberField className={width} label={t.assume.speed} unit={f.units.speed} value={a.speed} min={0.4} max={3} step={0.1} onChange={(speed) => assume({ speed })} />
        </Field>
      )}
      {(!only || only === "rate") && (
        <>
          <Field label={t.assume.rate}>
            <NumberField className={width} label={t.assume.rate} value={a.rate} min={0.5} max={mostRate(a.currency)} step={a.rate >= 1000 ? 500 : 1} onChange={(rate) => assume({ rate, currency: a.currency })} />
          </Field>
          <Field label={t.assume.currency}>
            <Select className={width} label={t.assume.currency} value={a.currency} onChange={(currency) => assume({ currency, rate: a.rate > mostRate(currency) ? USUAL[currency] : a.rate })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
          </Field>
        </>
      )}
      {(!only || only === "days") && (
        <Field label={t.assume.days}>
          <NumberField className={width} label={t.assume.days} value={a.days} min={1} max={366} step={1} onChange={(d) => assume({ days: Math.round(d) })} />
        </Field>
      )}
      <p className="mt-1 text-xs text-quiet">{t.assume.note}</p>
    </div>
  );
}

export function Section({ id, title, note, children, className }: { id?: string; title: string; note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cn("mt-20 scroll-mt-6 sm:mt-24", className)}>
      <h2 className="condensed text-xl">{title}</h2>
      {note && <p className="mt-1.5 max-w-[150ch] text-sm text-quiet">{note}</p>}
      {children}
    </section>
  );
}

/** How the log on screen is called. On paper the date has its year. */
export function useLogName(year = false) {
  const { t, f } = useT();
  const c = useStore((s) => s.counted);
  if (!c) return null;
  const { spanStart, spanEnd } = c.result.counts;
  return { sep: f.lang === "zh" ? "，" : ", ", name: c.opened.sample ? t.header.sampleName : c.opened.fileName, when: c.noClock ? "" : hasDates(spanStart) ? f.span(spanStart, spanEnd, year) : `${f.time(spanStart)} – ${f.time(spanEnd)}` };
}

/** The building the metres rest on, in one sentence. */
export function useSizes(counted: Counted) {
  const { t, f } = useT();
  const p: FloorParams = counted.settings.floor;
  const { trips } = counted;
  const { crossAisles } = counted.input.layout;
  const m = (v: number) => `${f.plain(v)}${NB}${f.units.m}`;
  const line = fill(t.sizes.line, {
    list: f.list([
      t.sizes.bay(m(p.bayLength)),
      t.sizes.pitch(m(p.aislePitch)),
      typeof p.depot === "number" ? t.sizes.doorAisle(counted.aisleNames[p.depot] ?? String(p.depot + 1)) : t.sizes.door[p.depot],
      ...(p.oddEvenFacing ? [t.sizes.oddEven] : []),
      ...(p.pairedRacks ? [t.sizes.paired] : []),
      ...(p.crossEvery !== null && crossAisles.length > 2 ? [t.sizes.cross(p.crossEvery)] : []),
      t.cut.short[trips.rule](counted.opened.headers[counted.settings.mapping.tour ?? -1] ?? "", trips.gapMin ?? 0),
    ]),
  });
  // What shared a cart is a guess about the work, which the reader has to know.
  return trips.rule === "orders" ? `${line}${f.gap}${t.counted.byOrder}` : trips.rule === "orders-chained" ? `${line}${f.gap}${t.counted.tooLong}` : line;
}

/** What the walked metres rest on: it depends on what made the trips. */
export function useBasis(counted: Counted) {
  const { t, f } = useT();
  const { rule } = counted.trips;
  const { byOrder, joined, tooLong, byPause, atLeast } = t.counted;
  return (rule === "orders" ? [byOrder, tooLong] : rule === "orders-chained" ? [joined, tooLong] : rule === "pauses" ? [byPause] : [atLeast]).join(f.gap);
}

/** What a cross aisle is called. Index 0 is the front, where the door is. */
export const crossName = (t: Dict, i: number, count: number) => (i === 0 ? t.floor.front : i === count - 1 ? t.floor.back : count === 3 ? t.floor.middleOnly : t.floor.middle(i));

export function useFloorLabels(crossAisles = 2): FloorLabels {
  const { t, f } = useT();
  return useMemo(() => {
    const metres = (place: string, walked: number, extra: number) =>
      fill(extra >= 1 ? t.floor.walkedWasted : t.floor.walkedHere, { place, walked: f.metres(walked).text, wasted: f.metres(extra).text });
    return {
      door: t.floor.door,
      aisle: t.floor.aisle,
      aisleNamed: t.floor.aisleNamed,
      timesWalked: t.floor.walkedTimes,
      aisleMetres: (name, walked, extra) => metres(t.floor.aisleNamed(name), walked, extra),
      crossMetres: (i, walked, extra) => metres(crossName(t, i, crossAisles), walked, extra),
      describe: (d) => {
        if (!d.shift) return [t.check.floor, ...d.marks].join(", ");
        const m = fill(t.floor.describe(d.aisles, d.shift.trips), { walked: f.metres(d.shift.walked).text, best: f.metres(d.shift.best).text });
        return `${m}${f.gap}${d.view === "best" ? t.floor.legendBest : isNothing(d.shift) ? t.floor.legendPlain : t.floor.legend}`;
      },
    };
  }, [t, f, crossAisles]);
}

/** The unit of every table and counter for one log. */
export const useUnit = (counted: Counted) => {
  const { f } = useT();
  const unit = unitFor(counted.result.metres.walked);
  const grain = grainOf(counted.result.metres.walked);
  const q = (m: number) => f.metres(m, unit, grain === 1000);
  return {
    unit,
    name: f.units[unit],
    grain,
    q,
    /** For a sentence: the waste of a long walk can be short, so it picks its own unit. */
    head: (m: number) => (unit === "km" && Math.round(m) < 1000 ? f.metres(m, "m") : q(m)),
    /** Hours and money of the metres as they are shown. */
    worth: (m: number, a: Assumptions) => worth(said(m), counted.result.counts.days, a),
  };
};

/** The empty plan, as far as the file has told us. */
export function Plan({ floor, marks, className, maxHeight, onHoverAisle }: { floor: Pick<Preview["floor"], "layout" | "stops" | "aisleNames">; marks?: Mark[]; className?: string; maxHeight?: number; onHoverAisle?: (aisle: number | null) => void }) {
  const labels = useFloorLabels();
  const stops = useMemo(() => Object.values(floor.stops), [floor]);
  return <Floor layout={floor.layout} stops={stops} aisleNames={floor.aisleNames} labels={labels} marks={marks} marksLinked={marks !== undefined} maxHeight={maxHeight} onHoverAisle={onHoverAisle} className={className} />;
}
