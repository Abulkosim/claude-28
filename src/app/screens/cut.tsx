import { useState } from "react";
import type { RowFilter, RowKinds, SheetInfo, TripSummary } from "../../engine/types";
import type { Settings } from "../data";
import { fill, useT, type Dict } from "../i18n";
import { Button } from "../ui/button";
import { Checkbox, Radios } from "../ui/choice";
import { NumberField } from "../ui/number-field";
import { Select } from "../ui/select";
import { Field } from "./parts";

const EVERY = "every";

/** "501 trips, typically 8 picks in 6 minutes, 2 orders each" */
export const shapeOf = (t: Dict, s: TripSummary) => t.cut.shape(s.trips, Math.round(s.picksPerTrip), s.minutesPerTrip === null ? null : Math.max(1, Math.round(s.minutesPerTrip)), s.rule === "orders" ? 0 : s.ordersPerTrip);

/** What makes a trip, in one line, and the other ways this log can be read. */
export function Cut({ trips, column, open, onOpen, onChange }: { trips: TripSummary; column: string; open: boolean; onOpen: (open: boolean) => void; onChange: (v: Settings["trips"]) => void }) {
  const { t, f } = useT();
  const usual = trips.gapMin ?? 20;
  return (
    <section id="trips" className="mt-2 scroll-mt-6">
      <p className="text-base">
        {fill(t.cut.line, { rule: t.cut.rules[trips.rule](column, usual), shape: shapeOf(t, trips) })}
        {f.gap}
        <Button variant="text" className="inline text-base font-normal" aria-expanded={open} aria-controls="cut" onClick={() => onOpen(!open)}>
          {t.cut.change}
        </Button>
      </p>
      {open && (
        <div id="cut" className="mt-3 max-w-[640px] animate-settle border-y border-rule py-2">
          <Radios
            label={t.cut.title}
            value={trips.rule}
            onChange={(rule) => onChange({ rule })}
            options={trips.choices.map((c) => ({
              value: c.rule,
              label: `${sentence(t.cut.rules[c.rule](column, c.rule === trips.rule ? usual : c.rule === "pauses" ? 5 : 20))}${f.lang === "zh" ? "，" : ", "}${t.cut.trips(c.trips)}`,
              note: t.cut.notes[c.rule],
              more: trips.gapMin !== null && (
                <Field label={t.cut.pause} note={trips.rule === "trip-column-pauses" ? t.cut.pauseNote : undefined} className="max-w-[520px]">
                  <NumberField className="w-36 shrink-0" label={t.cut.pause} unit={t.levers.minutesUnit} value={trips.gapMin} min={1} max={120} step={1} onChange={(v) => onChange({ rule: trips.rule, gapMin: Math.round(v) })} />
                </Field>
              ),
            }))}
          />
        </div>
      )}
    </section>
  );
}

const sentence = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Which sheets of a workbook are read, as one log. Nothing changes until the button is pressed, because each time the file is read again. */
export function Sheets({ sheets, onRead }: { sheets: SheetInfo[]; onRead: (names: string[]) => void }) {
  const { t } = useT();
  const [chosen, choose] = useState(() => sheets.filter((s) => s.read).map((s) => s.name));
  const same = sheets.every((s) => s.read === chosen.includes(s.name));
  return (
    <fieldset className="mt-5 max-w-[500px]">
      <legend className="text-sm font-medium">{t.check.sheets}</legend>
      <p className="text-xs text-quiet">{t.check.sheetsNote}</p>
      <div className="mt-1 max-h-[260px] overflow-y-auto">
        {sheets.map((s) => (
          <Checkbox key={s.name} checked={chosen.includes(s.name)} onCheckedChange={(on) => choose(sheets.map((x) => x.name).filter((x) => (x === s.name ? on === true : chosen.includes(x))))}>
            <span className="min-w-0 break-words">{s.name}</span>
            <span className="shrink-0 text-quiet">{t.check.rows(s.rows)}</span>
          </Checkbox>
        ))}
      </div>
      {!same && (
        <Button className="mt-2" disabled={!chosen.length} onClick={() => onRead(chosen)}>
          {t.check.readSheets}
        </Button>
      )}
    </fieldset>
  );
}

/** For a log that also has put-aways or cancelled lines: which kinds of rows are picks. */
export function RowsToCount({ kinds, filter, onChange }: { kinds: RowKinds[]; filter: RowFilter | null; onChange: (v: RowFilter | null) => void }) {
  const { t, f } = useT();
  const now = kinds.find((k) => k.col === filter?.col);
  const choose = (v: string) => {
    const kind = kinds.find((k) => String(k.col) === v);
    if (!kind) return onChange(null);
    const picks = kind.values.filter((x) => x.pick);
    onChange({ col: kind.col, keep: (picks.length ? picks : kind.values).map((x) => x.value) });
  };
  return (
    <section id="rows" className="scroll-mt-6">
      <h2 className="condensed text-lg">{t.check.rowsTitle}</h2>
      <div className="mt-2 grid min-h-14 grid-cols-[minmax(0,1fr)_minmax(0,210px)] items-center gap-4 text-sm max-sm:grid-cols-[minmax(0,1fr)_minmax(0,168px)]">
        <span className="font-medium">{t.check.rowsWhere}</span>
        <Select className="w-full" label={t.check.rowsTitle} value={now ? String(now.col) : EVERY} onChange={choose} options={[{ value: EVERY, label: t.check.rowsAll }, ...kinds.map((k) => ({ value: String(k.col), label: k.header }))]} />
      </div>
      {now && filter && (
        <fieldset>
          <legend className="text-sm text-quiet">{t.check.rowsAre}</legend>
          <div className="max-h-[260px] overflow-y-auto">
            {now.values.map(({ value, count }) => (
              <Checkbox
                key={value}
                checked={filter.keep.includes(value)}
                onCheckedChange={(on) => onChange({ col: now.col, keep: now.values.map((x) => x.value).filter((x) => (x === value ? on === true : filter.keep.includes(x))) })}
              >
                <span className="min-w-0 break-words">{value || t.check.rowsBlank}</span>
                <span className="shrink-0 text-quiet">{f.int(count)}</span>
              </Checkbox>
            ))}
          </div>
        </fieldset>
      )}
    </section>
  );
}
