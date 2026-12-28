import { Printer } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { unread } from "../cause";
import { copyText } from "../copy";
import { renderStill, type Counted } from "../data";
import { fill, Rich, useT } from "../i18n";
import { NB } from "../format";
import { framed } from "../frame";
import { headline } from "../headline";
import { MANY_LOST, moneyText, ways } from "../money";
import { useStore } from "../store";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { useDoubts } from "./doubts";
import { Qty, useAssumptions, useBasis, useFloorLabels, useLogName, useSizes, useUnit } from "./parts";
import { Places } from "./places";
import { main } from "./trust";
import { useProven } from "./how-counted";

/** Every number the report and its text copy share, so the two can't disagree. */
function useFacts(counted: Counted) {
  const { t, f } = useT();
  const a = useAssumptions();
  const { metres: m, counts, batching, slotting } = counted.result;
  const wasted = m.walked - m.best;
  const said = headline(t, f, counted.result);
  const { nothing } = said;
  const p = counted.input.params;
  const u = useUnit(counted);
  const w = u.worth(wasted, a);
  const add = ways(counted.result, p.cartOrders);
  const carts = {
    orders: t.levers.orders(p.cartOrders),
    window: t.levers.minutes(p.batchWindowMin),
  };
  const rows = [
    { name: t.levers.sort, saved: add.sort, takes: add.sort === null ? t.levers.sortNone : [t.levers.sortRules[m.sortRule], t.levers.sortTakes].join(f.gap) },
    { name: t.levers.order, saved: add.order, takes: nothing ? t.levers.orderDone : [t.levers.orderTakes, ...(add.sort === null ? [] : [t.levers.orderSort])].join(f.gap) },
    {
      name: t.levers.carts,
      saved: add.carts,
      takes: !batching.available
        ? t.levers[batching.reason === "no-clock" ? "cartsClock" : "cartsNone"]
        : p.cartOrders === 1
          ? fill(t.levers.cartsOne, carts)
          : [fill(t.levers.cartsTakes, carts), ...(p.batchWindowMin > 60 ? [t.levers.cartsWait(p.batchWindowMin)] : [])].join(f.gap),
    },
    { name: t.levers.slots, saved: add.slots, takes: add.slots === null ? t.levers.none : [fill(t.levers.slotsTakes, { swaps: t.levers.swaps(slotting.swaps.length) }), ...(slotting.cut ? [t.levers.cut] : [])].join(f.gap) },
    { name: t.levers.all, saved: add.all, takes: fill(t.levers.allTakes, { ways: t.levers.allOf[m.combinedUses], share: f.percent(add.all / m.walked) }) },
  ].map((l) => {
    // No order numbers: the row says so, and gives no number that would contradict it.
    if (l.saved === null) return { ...l, q: null, sign: "", money: "" };
    return { ...l, q: u.q(l.saved), sign: Math.round(l.saved / u.grain) > 0 ? "−" : "", money: t.report.perDay(f.sum(u.worth(l.saved, a).perDay, a.currency)) };
  });
  const moneyLine = fill(moneyText(t, counts, counted.doubts), {
    hours: f.duration(w.seconds),
    speed: `${f.plain(a.speed)}${NB}${f.units.speed}`,
    money: f.sum(w.perDay, a.currency),
    rate: f.money(a.rate, a.currency),
    year: f.about(w.perYear, a.currency),
    days: t.verdict.workdays(a.days),
  });
  const second = fill(said.second, { over: said.over });
  return { walked: u.head(m.walked), less: u.head(wasted), red: said.red, first: said.first, second, nothing, ways: rows, moneyLine, counts };
}

/** Width of the text on an A4 sheet, CSS pixels, and what the table takes of it. */
const SHEET = 695;
const TABLE = 215;
const GAP = 28;
/** What the margins leave of a sheet: the width in CSS pixels, the height in mm. */
const PAPERS = [
  { name: "a4", width: SHEET, height: 275 },
  { name: "letter", width: 718, height: 257 },
] as const;
/** The table beside the plan is this high, mm, so a lower plan saves nothing. */
const LEAST = 41;
/** Rounding of lines on paper, mm. */
const SPARE = 1.5;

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

/**
 * How high the plan may be on each paper, mm. An image can't take "what is left" on a printed page, and how much text there is
 * depends on the log and the language, so the sheet is laid out once at the width of the paper and the text is measured.
 * With so much text that not even the lowest plan fits, `fit` is how far the whole sheet shrinks to stay on one page.
 */
function useRoom(sheet: RefObject<HTMLElement | null>, plan: RefObject<HTMLElement | null>) {
  const [room, setRoom] = useState(PAPERS.map(() => ({ room: LEAST, fit: 1 })));
  const [, setFonts] = useState(false);
  useEffect(() => void document.fonts.ready.then(() => setFonts(true)), []);
  // After every render, because any of the text may have changed. The state only changes with the numbers.
  useLayoutEffect(() => {
    const row = [...sheet.current!.children].indexOf(plan.current!);
    const probe = document.createElement("div");
    probe.className = "as-print";
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText = "position:fixed;left:0;top:0;visibility:hidden;pointer-events:none";
    const copy = sheet.current!.cloneNode(true) as HTMLElement;
    copy.style.zoom = "1";
    const hole = copy.children[row] as HTMLElement;
    hole.replaceChildren();
    probe.append(copy);
    document.body.append(probe);
    const next = PAPERS.map((p) => {
      probe.style.width = `${p.width}px`;
      const text = (copy.offsetHeight / 96) * 25.4;
      const left = p.height - SPARE - text;
      return { room: Math.round(Math.max(LEAST, Math.min(85, left)) * 10) / 10, fit: left < LEAST ? Math.floor(((p.height - SPARE) / (text + LEAST)) * 100) / 100 : 1 };
    });
    probe.remove();
    setRoom((was) => (was.every((v, i) => v.room === next[i].room && v.fit === next[i].fit) ? was : next));
  });
  return room;
}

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
  const log = useLogName(true)!;
  const proven = useProven(counted);
  const sizes = useSizes(counted);
  const basis = useBasis(counted);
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
  const wide = width !== undefined && width >= 560;
  const onScreen = useStill(counted, wide ? width - TABLE - GAP : width, wide ? 380 : undefined);

  const skipped = unread(counted);
  const lost = skipped / counted.opened.rows > MANY_LOST ? t.verdict.skipped(skipped, counted.opened.rows) : null;
  const notes = [...(lost ? [lost] : []), ...main(counted.doubts, lost !== null).map(doubt)];
  const sheet = useRef<HTMLElement>(null);
  const room = useRoom(sheet, box);
  // One drawing for each paper size, so that its labels print at their own size.
  const planPx = (i: number) => Math.round((room[i].room / 25.4) * 96);
  const onA4 = useStill(counted, SHEET - TABLE - GAP, planPx(0));
  const onLetter = useStill(counted, SHEET - TABLE - GAP, planPx(1));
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
    if (copied !== "yes") return;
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
  const how = [`${fill(t.counted.walked, { term: t.counted.walkedTerm })}${f.gap}${basis}`, `${fill(t.counted.best, { term: t.counted.bestTerm })}${f.gap}${proven}`, t.counted.sameLog];

  return (
    <main className="page-x animate-appear pb-24 pt-4 print:p-0">
      <div className="no-print mx-auto flex max-w-[860px] flex-wrap items-center gap-2 pb-6">
        <Button variant="ghost" className="-ml-4" onClick={() => show("verdict")}>
          {t.ui.back}
        </Button>
        <span className="grow" />

        <Button variant={framed ? "primary" : "secondary"} className="min-w-40" onClick={() => void copyText(verdict).then((ok) => setCopied(ok ? "yes" : "no"))}>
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
          <div className="basis-full">
            <p className="text-sm" role="status">
              {t.report.copyFail(/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘C" : "Ctrl+C")}
            </p>
            <textarea ref={(el) => (el?.focus(), el?.select())} readOnly aria-label={t.report.copyText} value={verdict} className="mt-2 h-48 w-full rounded-control border border-rule bg-lift p-3 text-sm" />
          </div>
        )}
      </div>

      {/* At night the sheet is dimmed on screen. On paper it is paper. */}
      <article ref={sheet} data-theme="day" style={{ "--fit-a4": room[0].fit, "--fit-letter": room[1].fit } as CSSProperties} className="[@media_print_and_(max-height:288mm)]:[zoom:var(--fit-letter)] [@media_print_and_(min-height:288.1mm)]:[zoom:var(--fit-a4)] mx-auto max-w-[860px] bg-[#fff] px-[clamp(20px,6vw,56px)] py-[clamp(24px,6vw,52px)] text-[13px] leading-[18px] text-ink print:max-w-none print:text-[12px] print:leading-[16px] print:bg-[#fff] print:p-0 night:bg-lift print:night:bg-[#fff]">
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
            <p key={n} className="font-medium print:text-[12px] print:leading-[16px]">
              {n}
            </p>
          ))}
          {!facts.nothing && <p>{facts.moneyLine}</p>}
        </div>
        <div ref={box} className={cn("mt-3 print:flex print:gap-7", wide && "flex gap-7")}>
          <div className="shrink-0">
            <img src={onScreen} srcSet={onScreen && `${onScreen} 2x`} alt={facts.nothing ? t.floor.legendPlain : t.floor.legend} className="block w-auto max-w-full print:hidden" />
            {/* The query sees the whole page, 297 or 279 mm. A browser that leaves the margins out gets the smaller drawing, which fits both. */}
            {[onA4, onLetter].map((src, i) => (
              <img key={i} src={src} srcSet={src && `${src} 2x`} alt="" className={cn("hidden w-auto max-w-full print:max-h-[var(--room)]", i ? "[@media_print_and_(max-height:288mm)]:block" : "[@media_print_and_(min-height:288.1mm)]:block")} style={{ "--room": `${room[i].room}mm` } as CSSProperties} />
            ))}
          </div>
          <div className={cn("min-w-0 grow print:mt-0", !wide && "mt-4")}>
            <Places counted={counted} both={false} dense />
          </div>
        </div>
        <p className="mt-1.5 text-quiet">
          {facts.nothing ? t.floor.legendPlain : t.floor.legend}
          {f.gap}
          {sizes}
        </p>

        <h2 className="condensed mt-4 text-lg print:mt-2.5">{t.levers.title}</h2>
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

        <div className="mt-3.5 grid gap-x-10 print:mt-2 gap-y-4 sm:grid-cols-[1.45fr_1fr]">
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
        <p className="mt-3 text-quiet print:mt-1.5">{[t.counted.log(c.tours, c.picks, c.pickers, c.locations), made, counted.opened.sample ? t.report.sample : ""].join(f.gap)}</p>
      </article>
    </main>
  );
}

/** Today by the person's own clock, as the wall-clock time the formatters expect. */
const localNow = () => Date.now() - new Date().getTimezoneOffset() * 60_000;
