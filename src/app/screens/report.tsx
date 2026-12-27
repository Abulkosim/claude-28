import { Printer } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { renderStill, type Counted } from "../data";
import { fill, Rich, useT } from "../i18n";
import { NB } from "../format";
import { CLOSE, MANY_LOST, NOTHING, sortSaves, worth } from "../money";
import { useStore } from "../store";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { main, useDoubts } from "./doubts";
import { Qty, useAssumptions, useFloorLabels, useLogName, useSizes } from "./parts";
import { useProven } from "./how-counted";

const framed = (() => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
})();

/** Every number the report and its text copy share, so the two can't disagree. */
function useFacts(counted: Counted) {
  const { t, f } = useT();
  const a = useAssumptions();
  const { metres: m, counts, batching, slotting } = counted.result;
  const wasted = m.walked - m.best;
  const nothing = wasted < NOTHING;
  const w = worth(wasted, counts.days, a);
  const over = m.best > 0 ? wasted / m.best : 0;
  const p = counted.input.params;
  const sorted = sortSaves(m);
  const ways = [
    { name: t.levers.sort, saved: sorted, takes: sorted !== null ? t.levers.sortTakes : nothing ? t.levers.orderDone : t.levers.sortNone },
    { name: t.levers.order, saved: nothing ? null : wasted, takes: nothing ? t.levers.orderDone : t.levers.orderTakes },
    { name: t.levers.carts, saved: batching.available ? m.walked - m.batched : null, takes: !batching.available ? t.levers[batching.reason === "no-clock" ? "cartsClock" : "cartsNone"] : fill(t.levers.cartsTakes, { orders: t.levers.orders(p.cartOrders), window: t.levers.minutes(p.batchWindowMin) }) },
    { name: t.levers.slots, saved: m.walked - m.slotted, takes: fill(t.levers.slotsTakes, { swaps: t.levers.swaps(slotting.swaps.length) }) },
    { name: t.levers.all, saved: m.walked - m.combined, takes: fill(t.levers.allTakes, { share: f.percent((m.walked - m.combined) / m.walked) }) },
  ].map((l) => {
    // No order numbers: the row says so, and gives no number that would contradict it.
    if (l.saved === null) return { ...l, q: null, sign: "", money: "" };
    return { ...l, q: f.metres(l.saved, "km"), sign: Math.round(l.saved / 100) > 0 ? "−" : "", money: t.report.perDay(f.sum(worth(l.saved, counts.days, a).perDay, a.currency)) };
  });
  const moneyLine = fill(counts.days > 1 ? t.verdict.moneyDays : t.verdict.money, {
    hours: f.duration(w.seconds),
    speed: `${f.plain(a.speed)}${NB}${f.units.speed}`,
    money: f.sum(w.perDay, a.currency),
    rate: f.money(a.rate, a.currency),
    year: f.about(w.perYear, a.currency),
    days: t.verdict.workdays(a.days),
  });
  const [walked, less] = [f.metres(m.walked), f.metres(wasted)];
  const first = nothing ? t.verdict.noneTitle(counts.days) : t.verdict.walked(counts.days);
  const second = nothing ? (wasted < 0.5 ? t.verdict.noneZero : t.verdict.noneSize) : fill(over < CLOSE ? t.verdict.close : t.verdict.wasted, { over: f.percent(Math.max(over, 0.001)) });
  return { walked, less, red: !nothing && over >= CLOSE, first, second, nothing, ways, moneyLine, counts };
}

/** Width of the text on an A4 sheet, CSS pixels. */
const SHEET = 695;
/** Height of everything on the printed page but the plan and the doubts, mm. */
const TEXT = { en: 195, ru: 203, uz: 203, zh: 182 };
/** What the margins leave of the sheet's height, mm. */
const A4 = 275;
const LETTER = 257;
const planFor = (mm: number) => Math.round((Math.max(30, Math.min(85, mm)) / 25.4) * 96);

/** The plan drawn for the size it is shown at, so its labels keep theirs. */
function useStill(counted: Counted, width: number | undefined, maxHeight?: number) {
  const labels = useFloorLabels();
  const [still, setStill] = useState<string>();
  useEffect(() => {
    if (!width) return;
    let live = true;
    // The names on the drawing are set in our font, so it has to be there first.
    void document.fonts.ready.then(() => live && setStill(renderStill(counted.shift, { view: "walked", width, maxHeight, theme: "day", aisleNames: counted.aisleNames, labels } as StillOptions)));
    return () => {
      live = false;
    };
  }, [counted.shift, counted.aisleNames, labels, width, maxHeight]);
  return still;
}
type StillOptions = Parameters<typeof renderStill>[1];

/** True when the headline would take a third line on the sheet at its full size. */
function useLong(h1: RefObject<HTMLElement | null>, text: string) {
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = h1.current!;
    const probe = el.cloneNode(true) as HTMLElement;
    probe.style.cssText = `position:absolute;visibility:hidden;width:${SHEET}px;font-size:44px;line-height:46px`;
    el.parentElement!.append(probe);
    setLong(probe.offsetHeight > 100);
    probe.remove();
  }, [h1, text]);
  return long;
}

export function Report({ counted }: { counted: Counted }) {
  const { t, f } = useT();
  const show = useStore((s) => s.show);
  const facts = useFacts(counted);
  const log = useLogName()!;
  const proven = useProven(counted);
  const sizes = useSizes(counted);
  const doubt = useDoubts();
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const c = facts.counts;
  const made = fill(t.report.made, { date: f.dateLong(localNow()) });

  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number>();
  useLayoutEffect(() => {
    const measure = () => setWidth(box.current?.clientWidth || undefined);
    measure();
    addEventListener("resize", measure);
    return () => removeEventListener("resize", measure);
  }, []);
  const onScreen = useStill(counted, width);

  const lost = counted.lost / counted.opened.rows > MANY_LOST ? t.verdict.skipped(counted.lost, counted.opened.rows) : null;
  const notes = [...(lost ? [lost] : []), ...main(counted.doubts, lost !== null).map(doubt)];
  // An image can't take "what is left" on a printed page, so the lines above and below it are counted here.
  const text = TEXT[f.lang] + notes.reduce((mm, n) => mm + 5.3 * Math.ceil(n.length / (f.lang === "zh" ? 45 : 78)), 0);
  const room = `max(30mm, 100vh - ${text}mm)`;
  // One drawing for each paper size, so that its labels print at their own size.
  const onA4 = useStill(counted, SHEET, planFor(A4 - text));
  const onLetter = useStill(counted, SHEET, planFor(LETTER - text));
  const plain = { walked: facts.walked.text, wasted: facts.less.text };
  const verdict = [
    `Qadam. ${f.list([log.name, ...(log.when ? [log.when] : [])])}`,
    "",
    fill(facts.first, plain),
    fill(facts.second, plain),
    ...notes,
    ...(facts.nothing ? [] : [facts.moneyLine]),
    "",
    t.levers.title,
    ...facts.ways.map((l) => f.pair(l.name, l.q ? [f.list([`${l.sign}${l.q.text}`, l.money]) + f.stop, l.takes].join(f.gap) : l.takes)),
    "",
    [t.counted.log(c.tours, c.picks, c.pickers, c.locations), sizes, proven].join(f.gap),
    ...(counted.opened.sample ? [t.report.sample] : []),
  ].join("\n");

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(null), 2200);
    return () => clearTimeout(id);
  }, [copied]);
  // The file name a browser offers for the PDF.
  useEffect(() => {
    const was = document.title;
    document.title = `Qadam, ${f.list([log.name, ...(log.when ? [log.when] : [])])}`;
    return () => void (document.title = was);
  }, [log.name, log.when, f]);

  const h1 = useRef<HTMLHeadingElement>(null);
  const long = useLong(h1, facts.first + facts.second);
  const how = [fill(t.counted.walked, { term: t.counted.walkedTerm }), `${fill(t.counted.best, { term: t.counted.bestTerm })}${f.gap}${proven}`, fill(t.counted.wasted, { term: t.counted.wastedTerm }), t.counted.sameLog];

  return (
    <main className="page-x animate-appear pb-24 pt-4 print:p-0">
      <div className="no-print mx-auto flex max-w-[860px] flex-wrap items-center gap-2 pb-6">
        <Button variant="ghost" className="-ml-4" onClick={() => show("verdict")}>
          {t.ui.back}
        </Button>
        <span className="grow" />

        <Button className="min-w-40" onClick={() => void copy(verdict).then((ok) => setCopied(ok ? "yes" : "no"))}>
          <span aria-live="polite">{copied === "yes" ? t.report.copied : t.report.copy}</span>
        </Button>
        {!framed && (
          <Button variant="primary" onClick={() => window.print()}>
            <Printer />
            {t.report.print}
          </Button>
        )}
        {framed && <p className="basis-full text-sm text-quiet">{t.report.framed}</p>}
        {copied === "no" && (
          <p className="basis-full text-sm" role="status">
            {t.report.copyFail}
          </p>
        )}
      </div>

      {/* At night the sheet is dimmed on screen. On paper it is paper. */}
      <article data-theme="day" className="mx-auto max-w-[860px] bg-[#fff] px-[clamp(20px,6vw,56px)] py-[clamp(24px,6vw,52px)] text-[13px] leading-[18px] text-ink print:max-w-none print:text-[12px] print:leading-[16px] print:bg-[#fff] print:p-0 night:bg-lift print:night:bg-[#fff]">
        <div className="flex items-baseline justify-between gap-x-6 text-quiet">
          <p className="flex min-w-0 items-baseline">
            <span className="condensed mr-3 text-lg text-ink">Qadam</span>
            <span className="truncate">{log.name}</span>
          </p>
          <p className="shrink-0">{log.when}</p>
        </div>
        <h1 ref={h1} className={cn("condensed mt-2.5 text-xl sm:text-2xl", long && "sm:text-xl")}>
          <span className="block">
            <Rich text={facts.first} parts={{ walked: <Qty q={facts.walked} /> }} />
          </span>
          <span className="block">
            <Rich text={facts.second} parts={{ walked: <Qty q={facts.walked} />, wasted: <Qty q={facts.less} className={facts.red ? "text-waste" : undefined} /> }} />
          </span>
        </h1>
        <div className="mt-2 grid gap-0.5 text-sm">
          {notes.map((n) => (
            <p key={n} className="font-medium">
              {n}
            </p>
          ))}
          {!facts.nothing && <p>{facts.moneyLine}</p>}
        </div>
        <div ref={box} className="mt-3">
          <img src={onScreen} srcSet={onScreen && `${onScreen} 2x`} alt={facts.nothing ? t.floor.legendPlain : t.floor.legend} className="block w-auto max-w-full print:hidden" />
          {[onA4, onLetter].map((src, i) => (
            <img key={i} src={src} srcSet={src && `${src} 2x`} alt="" className={cn("hidden w-auto max-w-full print:max-h-[var(--room)]", i ? "[@media_print_and_(max-height:268mm)]:block" : "[@media_print_and_(min-height:268.1mm)]:block")} style={{ "--room": room } as CSSProperties} />
          ))}
        </div>
        <p className="mt-1.5 text-quiet">
          {facts.nothing ? t.floor.legendPlain : t.floor.legend}
          {f.gap}
          {sizes}
        </p>

        <h2 className="condensed mt-4 text-lg">{t.levers.title}</h2>
        <p className="text-quiet">{t.levers.note}</p>
        {/* Name and numbers share a baseline: they are cells of one line, and what it takes goes under them. */}
        <div className="mt-1.5">
          {facts.ways.map((l, i) => (
            <div key={l.name} className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 py-1 print:pb-0.5 print:pt-0 sm:grid-cols-[minmax(0,1fr)_6.5rem_10.5rem]", i === facts.ways.length - 1 ? "border-t-2 border-ink" : "border-t border-rule")}>
              <p className="min-w-0 max-sm:row-span-2">
                <span className={cn("text-sm", i === facts.ways.length - 1 ? "font-semibold" : "font-medium")}>{l.name}</span>
              </p>
              <p className="condensed min-h-[26px] whitespace-nowrap text-right text-lg">{l.q && <Qty q={l.q} sign={l.sign} />}</p>
              <p className="whitespace-nowrap text-right text-sm max-sm:col-start-2 max-sm:row-start-2">{l.money}</p>
              <p className="text-quiet max-sm:col-span-2 sm:col-span-3 sm:-mt-1">{l.takes}</p>
            </div>
          ))}
        </div>

        <div className="mt-3.5 grid gap-x-10 gap-y-4 sm:grid-cols-[1.35fr_1fr]">
          <div>
            <h3 className="font-semibold">{t.counted.title}</h3>
            <p className="mt-0.5 text-quiet">{how.join(f.gap)}</p>
          </div>
          <div>
            <h3 className="font-semibold">{t.counted.limits}</h3>
            <ul className="mt-0.5 text-quiet">
              {t.counted.limitList.map((l) => (
                <li key={l} className="pl-3 -indent-3">
                  {l}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <p className="mt-3 text-quiet">{[t.counted.log(c.tours, c.picks, c.pickers, c.locations), made, counted.opened.sample ? t.report.sample : ""].join(f.gap)}</p>
      </article>
    </main>
  );
}

/** Today by the person's own clock, as the wall-clock time the formatters expect. */
const localNow = () => Date.now() - new Date().getTimezoneOffset() * 60_000;

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers and framed pages: the selection way.
    const el = document.createElement("textarea");
    el.value = text;
    el.style.cssText = "position:fixed;opacity:0";
    document.body.append(el);
    el.select();
    const ok = document.execCommand("copy");
    el.remove();
    return ok;
  }
}
