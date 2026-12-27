import { Printer } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { renderStill, type Counted } from "../data";
import { fill, Rich, useT } from "../i18n";
import { CLOSE, NOTHING, worth } from "../money";
import { useStore } from "../store";
import { Button } from "../ui/button";
import { Qty, useFloorLabels, useLogName } from "./parts";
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
  const a = useStore((s) => s.assumptions);
  const { metres: m, counts } = counted.result;
  const wasted = m.walked - m.best;
  const nothing = wasted < NOTHING;
  const w = worth(wasted, counts.days, a);
  const over = m.best > 0 ? wasted / m.best : 0;
  const money = (metres: number) => f.sum(worth(metres, counts.days, a).perDay, a.currency);
  const p = counted.input.params;
  const levers = [
    { name: t.levers.order, saved: wasted, takes: nothing ? t.levers.orderDone : t.levers.orderTakes },
    { name: t.levers.carts, saved: m.walked - m.batched, takes: !counted.result.batching.available ? t.levers.cartsNone : fill(t.levers.cartsTakes, { orders: t.levers.orders(p.cartOrders), window: t.levers.minutes(p.batchWindowMin) }) },
    { name: t.levers.slots, saved: m.walked - m.slotted, takes: fill(t.levers.slotsTakes, { swaps: t.levers.swaps(counted.result.slotting.swaps.length) }) },
    { name: t.levers.all, saved: m.walked - m.combined, takes: t.levers.allTakes },
  ].map((l) => ({ ...l, q: f.metres(l.saved, "km"), sign: Math.round(l.saved / 100) > 0 ? "−" : "", money: `${money(l.saved)} ${t.report.perDay}` }));
  const moneyLine = fill(t.verdict.money, {
    hours: f.duration(w.seconds),
    speed: `${f.plain(a.speed)} ${f.units.speed}`,
    money: f.sum(w.perDay, a.currency),
    rate: f.money(a.rate, a.currency),
    year: f.sum(w.perYear, a.currency),
    days: t.verdict.workdays(a.days),
  });
  return { walked: f.metres(m.walked), wasted: f.metres(wasted), nothing, close: over < CLOSE, over: f.percent(Math.max(over, 0.001)), levers, moneyLine, counts };
}

export function Report({ counted }: { counted: Counted }) {
  const { t, f } = useT();
  const show = useStore((s) => s.show);
  const facts = useFacts(counted);
  const log = useLogName()!;
  const proven = useProven(counted);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const c = facts.counts;
  const made = fill(t.report.made, { date: f.dateLong(localNow()) });

  const labels = useFloorLabels();
  const [still, setStill] = useState<string>();
  useEffect(() => {
    let live = true;
    // The names on the drawing are set in our font, so it has to be there first.
    void document.fonts.ready.then(() => live && setStill(renderStill(counted.shift, { view: "walked", width: 900, theme: "day", aisleNames: counted.aisleNames, labels })));
    return () => {
      live = false;
    };
  }, [counted.shift, counted.aisleNames, labels]);

  const sentences = [
    fill(t.verdict.walked(c.days), { walked: facts.walked.text }),
    facts.nothing ? t.verdict.none : facts.close ? fill(t.verdict.close, { over: facts.over }) : fill(t.verdict.wasted, { wasted: facts.wasted.text }),
  ];
  const text = [
    `Qadam. ${log.name}, ${log.when}`,
    "",
    ...sentences,
    ...(facts.nothing ? [] : [facts.moneyLine]),
    "",
    t.levers.title,
    ...facts.levers.map((l) => `${l.name}: ${l.sign}${l.q.text}, ${l.money}. ${l.takes}`),
    "",
    `${t.counted.log(c.tours, c.picks, c.pickers, c.locations)} ${proven}`,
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
    document.title = `Qadam, ${log.name}, ${log.when}`;
    return () => void (document.title = was);
  }, [log.name, log.when]);

  const block = (title: string, children: ReactNode) => (
    <div>
      <h3 className="text-[13px] font-semibold leading-[18px]">{title}</h3>
      <div className="mt-0.5 text-quiet">{children}</div>
    </div>
  );

  return (
    <main className="page-x animate-appear pb-24 pt-4 print:p-0">
      <div className="no-print mx-auto flex max-w-[860px] flex-wrap items-center gap-2 pb-6">
        <Button variant="ghost" className="-ml-4" onClick={() => show("verdict")}>
          {t.ui.back}
        </Button>
        <span className="grow" />

        <Button className="min-w-40" onClick={() => void copy(text).then((ok) => setCopied(ok ? "yes" : "no"))}>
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

      <article data-theme="day" className="mx-auto max-w-[860px] bg-[#fff] px-[clamp(20px,6vw,56px)] py-[clamp(24px,6vw,52px)] text-[13px] leading-[18px] text-ink print:max-w-none print:p-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 text-quiet">
          <p>
            <span className="condensed mr-3 text-lg text-ink">Qadam</span>
            <span className="break-words">{log.name}</span>
          </p>
          <p>{log.when}</p>
        </div>
        <h1 className="condensed mt-4 text-2xl">
          <Rich text={t.verdict.walked(c.days)} parts={{ walked: <Qty q={facts.walked} /> }} />
          <br />
          {facts.nothing || facts.close ? (
            sentences[1]
          ) : (
            <Rich text={t.verdict.wasted} parts={{ wasted: <Qty q={facts.wasted} className="text-waste" /> }} />
          )}
        </h1>
        <div className="mt-5 grid gap-x-8 gap-y-3 sm:grid-cols-[2.1fr_1fr] print:grid-cols-[auto_1fr]">
          <div>
            {/* The one thing that gives way so the sheet stays one page: the rest needs about 203 mm. */}
            <img src={still} alt={t.floor.legend} className="block w-full print:max-h-[max(36mm,calc(100vh-203mm))] print:w-auto" />
          </div>
          <div className="grid content-start gap-3 text-sm">
            {!facts.nothing && <p>{facts.moneyLine}</p>}
            <p className="text-quiet">{t.counted.log(c.tours, c.picks, c.pickers, c.locations)}</p>
          </div>
        </div>
        <p className="mt-1.5 text-quiet">{t.floor.legend}</p>

        <h2 className="condensed mt-5 text-lg">{t.levers.title}</h2>
        <table className="mt-2 w-full border-collapse">
          <tbody>
            {facts.levers.map((l, i) => (
              <tr key={l.name} className="border-t border-rule align-baseline">
                <td className="py-1.5 pr-4">
                  <span className={i === 3 ? "text-sm font-semibold" : "text-sm font-medium"}>{l.name}</span>
                  <span className="block text-quiet">{l.takes}</span>
                </td>
                <td className="condensed whitespace-nowrap py-1.5 pl-4 text-right text-lg">
                  <Qty q={l.q} sign={l.sign} />
                </td>
                <td className="whitespace-nowrap py-1.5 pl-6 text-right text-sm max-sm:hidden">{l.money}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-5 grid gap-x-10 gap-y-4 sm:grid-cols-2 print:grid-cols-2">
          {block(t.counted.title, [t.counted.walked, t.counted.best, proven].join(f.gap))}
          {block(
            t.counted.limits,
            t.counted.limitList.map((l) => (
              <span key={l} className="block">
                {l}
              </span>
            )),
          )}
        </div>
        <p className="mt-4 border-t border-rule pt-2 text-quiet">{[t.levers.note, made, counted.opened.sample ? t.report.sample : ""].join(f.gap)}</p>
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
