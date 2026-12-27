import { useMemo, type ReactNode } from "react";
import { Floor, hasDates, type FloorLabels, type Mark, type Preview } from "../data";
import type { Quantity } from "../format";
import { fill, useT, type Dict } from "../i18n";
import { CURRENCIES, useStore } from "../store";
import { cn } from "../ui/cn";
import { NumberField } from "../ui/number-field";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Select } from "../ui/select";

/** A number with its unit set smaller. Never breaks between the two. */
export function Qty({ q, sign, className }: { q: Quantity; sign?: string; className?: string }) {
  return (
    <span className={cn("whitespace-nowrap", className)}>
      {sign}
      {q.value}
      <span className="ml-[0.16em] text-[0.62em] font-medium opacity-80">{q.unit}</span>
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

/** A value inside a sentence that opens its editor. */
export function Editable({ label, value, children }: { label: string; value: ReactNode; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger className="editable relative rounded-[2px] text-ink pointer-coarse:before:absolute pointer-coarse:before:-inset-x-1 pointer-coarse:before:-inset-y-2" aria-label={typeof value === "string" ? `${value}. ${label}` : label}>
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

export function AssumeFields({ only }: { only?: "speed" | "rate" | "days" }) {
  const { t, f } = useT();
  const a = useStore((s) => s.assumptions);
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
            <NumberField className={width} label={t.assume.rate} value={a.rate} min={0.5} max={10_000_000} step={a.rate >= 1000 ? 500 : 1} onChange={(rate) => assume({ rate })} />
          </Field>
          <Field label={t.assume.currency}>
            <Select className={width} label={t.assume.currency} value={a.currency} onChange={(currency) => assume({ currency })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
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

export function Section({ title, note, children, className }: { title: string; note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("mt-20 sm:mt-24", className)}>
      <h2 className="condensed text-xl">{title}</h2>
      {note && <p className="mt-1.5 max-w-[68ch] text-sm text-quiet">{note}</p>}
      {children}
    </section>
  );
}

/** How the log on screen is called. */
export function useLogName() {
  const { t, f } = useT();
  const c = useStore((s) => s.counted);
  if (!c) return null;
  const { spanStart, spanEnd } = c.result.counts;
  return { sep: f.lang === "zh" ? "，" : ", ", name: c.opened.sample ? t.header.sampleName : c.opened.fileName, when: hasDates(spanStart) ? f.span(spanStart, spanEnd) : `${f.time(spanStart)} – ${f.time(spanEnd)}` };
}

/** What a cross aisle is called. Index 0 is the front, where the door is. */
export const crossName = (t: Dict, i: number, count: number) => (i === 0 ? t.floor.front : i === count - 1 ? t.floor.back : t.floor.middle(i));

export function useFloorLabels(crossAisles = 2): FloorLabels {
  const { t, f } = useT();
  return useMemo(() => {
    const metres = (place: string, walked: number, extra: number) =>
      fill(extra >= 1 ? t.floor.walkedWasted : t.floor.walkedHere, { place, walked: f.metres(walked).text, wasted: f.metres(extra).text });
    return {
      door: t.floor.door,
      aisle: t.floor.aisle,
      timesWalked: t.floor.walkedTimes,
      aisleMetres: (name, walked, extra) => metres(`${t.floor.aisle} ${name}`, walked, extra),
      crossMetres: (i, walked, extra) => metres(crossName(t, i, crossAisles), walked, extra),
      describe: (d) => {
        if (!d.shift) return [t.check.floor, ...d.marks].join(", ");
        const m = fill(t.floor.describe(d.aisles, d.shift.trips), { walked: f.metres(d.shift.walked).text, best: f.metres(d.shift.best).text });
        return `${m} ${d.view === "best" ? t.floor.legendBest : t.floor.legend}`;
      },
    };
  }, [t, f, crossAisles]);
}

/** The empty plan, as far as the file has told us. */
export function Plan({ floor, marks, className }: { floor: Pick<Preview["floor"], "layout" | "stops" | "aisleNames">; marks?: Mark[]; className?: string }) {
  const labels = useFloorLabels();
  const stops = useMemo(() => Object.values(floor.stops), [floor]);
  return <Floor layout={floor.layout} stops={stops} aisleNames={floor.aisleNames} labels={labels} marks={marks} marksLinked={marks !== undefined} className={className} />;
}
