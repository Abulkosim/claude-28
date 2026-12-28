import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { hasDates, type Counted } from "../data";
import { useT } from "../i18n";
import { useKeys } from "../keys";
import { bestOrders } from "../export";
import { isNothing } from "../money";
import { showFloor } from "../scroll";
import { useStore } from "../store";
import { tripTotals } from "../trip";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { Table, Td, Th, Tr } from "../ui/table";
import { Download } from "./download";
import { Section } from "./parts";

type Column = "trip" | "picker" | "time" | "stops" | "walked" | "best" | "wasted";
const FIRST = 8;
const MORE = 25;

export function Trips({ counted }: { counted: Counted }) {
  const { t, f } = useT();
  const { input, result, noClock } = counted;
  const chosen = useStore((s) => s.trip);
  const setTrip = useStore((s) => s.setTrip);
  const nothing = isNothing(result.metres);
  const [sort, setSort] = useState<{ by: Column; down: boolean }>({ by: "wasted", down: true });
  const [shown, setShown] = useState(FIRST);
  /** The row the keyboard is on: a position in the list, not a trip. */
  const [at, setAt] = useState(-1);
  const body = useRef<HTMLTableSectionElement>(null);

  const rows = useMemo(() => {
    const all = input.tours.map((tour, i) => ({ i, tour, r: result.tours[i], wasted: result.tours[i].walked - result.tours[i].best }));
    const key: Record<Column, (x: (typeof all)[number]) => number | string> = {
      trip: (x) => x.tour.id,
      picker: (x) => x.tour.picker,
      time: (x) => x.tour.start,
      stops: (x) => x.tour.picks.length,
      walked: (x) => x.r.walked,
      best: (x) => x.r.best,
      wasted: (x) => x.wasted,
    };
    const k = key[sort.by];
    const text = new Intl.Collator(f.locale, { numeric: true }).compare;
    return all.sort((a, b) => {
      const x = k(a);
      const y = k(b);
      const d = typeof x === "string" ? text(x, y as string) : x - (y as number);
      return (sort.down ? -d : d) || a.i - b.i;
    });
  }, [input, result, sort, f]);

  const go = (to: number) => {
    const next = Math.min(rows.length - 1, Math.max(0, to));
    if (next >= shown) setShown(next + 1);
    setAt(next);
    // After the row exists.
    requestAnimationFrame(() => {
      const el = body.current?.rows[next];
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: "nearest" });
    });
  };
  const pick = (i: number) => {
    // First there, then the drawing: a trip that draws itself above the screen is missed.
    showFloor(() => setTrip(i));
  };
  useKeys({
    ...(nothing ? {} : { j: () => go(at + 1), k: () => go(at - 1) }),
    Escape: () => setTrip(null),
  });
  const onKey = (e: KeyboardEvent, pos: number) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      go(pos + (e.key === "ArrowDown" ? 1 : -1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(rows[pos].i);
    }
  };

  const head = (by: Column, label: string, num: boolean, className?: string) => (
    <Th num={num} className={className} sort={sort.by !== by ? "none" : sort.down ? "descending" : "ascending"} onSort={() => (setSort({ by, down: sort.by === by ? !sort.down : num }), setAt(-1))}>
      {label}
    </Th>
  );
  const many = result.counts.days > 1 && hasDates(result.counts.spanStart);
  const wide = "max-sm:hidden";

  // Nothing was wasted, so no trip is worse than another.
  if (nothing) return null;
  return (
    <Section title={t.trips.title}>
      <Download label={t.lists.downloadStops} fileName={t.lists.stopsFile} rows={() => bestOrders(counted, t)} className="mt-1.5" />
      <Table className="mt-4">
        <thead>
          <Tr>
            {head("trip", t.trips.trip, false)}
            {head("picker", t.trips.picker, false, wide)}
            {!noClock && head("time", t.trips.time, true, wide)}
            {head("stops", t.trips.stops, true, "max-md:hidden")}
            {head("walked", f.inUnit(t.trips.walked, f.units.m), true)}
            {head("best", f.inUnit(t.trips.best, f.units.m), true, wide)}
            {head("wasted", f.inUnit(t.trips.wasted, f.units.m), true)}
          </Tr>
        </thead>
        <tbody ref={body}>
          {rows.slice(0, shown).map(({ i, tour }, pos) => {
            const m = tripTotals(result)[i];
            const time = many ? f.dateTime(tour.start) : f.time(tour.start);
            return (
              <Tr
                key={i}
                tabIndex={pos === Math.max(0, at) ? 0 : -1}
                aria-current={chosen === i || undefined}
                onFocus={() => setAt(pos)}
                onKeyDown={(e) => onKey(e, pos)}
                onClick={() => pick(i)}
                className={cn("cursor-pointer transition-colors duration-150 hover:bg-ink/5 relative outline-none focus-visible:after:absolute focus-visible:after:-inset-x-2.5 focus-visible:after:inset-y-0 focus-visible:after:outline-2 focus-visible:after:outline-ink", chosen === i && "bg-ink/10 hover:bg-ink/10")}
              >
                <Td className="font-medium max-sm:py-2.5 sm:whitespace-nowrap">
                  <span className="break-all">{tour.id}</span>
                  <span className="block text-xs font-normal text-quiet sm:hidden">
                    {f.list([tour.picker || t.pickers.unknown, ...(noClock ? [] : [time])])}
                  </span>
                </Td>
                <Td className={wide}>
                  <span className="line-clamp-1 break-all">{tour.picker || t.pickers.unknown}</span>
                </Td>
                {!noClock && (
                  <Td num className={cn("text-quiet", wide)}>
                    {time}
                  </Td>
                )}
                <Td num className="text-quiet max-md:hidden">
                  {f.int(tour.picks.length)}
                </Td>
                <Td num>{f.metres(m.walked, "m").value}</Td>
                <Td num className={wide}>
                  {f.metres(m.best, "m").value}
                </Td>
                <Td num className="font-semibold">
                  {f.metres(m.wasted, "m").value}
                </Td>
              </Tr>
            );
          })}
        </tbody>
      </Table>
      {shown < rows.length && (
        <p className="mt-4 flex items-center gap-4 text-sm text-quiet">
          <Button onClick={() => setShown(shown + MORE)}>{t.trips.more(Math.min(MORE, rows.length - shown))}</Button>
          {t.trips.of(shown, rows.length)}
        </p>
      )}
    </Section>
  );
}
