import { useMemo, useState, type ReactNode } from "react";
import { Floor, type Counted } from "../data";
import { fill, Rich, useT } from "../i18n";
import { itemsMoved, swapList, swapMetres } from "../export";
import { isNothing, ways } from "../money";
import { useStore } from "../store";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { NumberField } from "../ui/number-field";
import { Download } from "./download";
import { Editable, Field, Qty, Section, useAssumptions, useFloorLabels, useUnit } from "./parts";

/** The columns of the ledger, shared by its head and its rows. */
const COLS = "grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 lg:grid-cols-[minmax(0,1.25fr)_9.5rem_8.5rem_minmax(0,1.35fr)] lg:gap-x-8";

export function Levers({ counted }: { counted: Counted }) {
  const { t, f } = useT();
  const { metres: m, batching, slotting } = counted.result;
  const a = useAssumptions();
  const params = useStore((s) => s.params);
  const recounting = useStore((s) => s.recounting);
  const setParams = useStore((s) => s.setParams);
  const [open, setOpen] = useState(false);
  const field = "w-36 shrink-0";
  const u = useUnit(counted);
  const day = (saved: number) => f.sum(u.worth(saved, a).perDay, a.currency);
  const adds = ways(counted.result, counted.input.params.cartOrders);
  const done = isNothing(m);
  const one = params.cartOrders === 1;

  const row = (name: string, saved: number | null, takes: ReactNode, opts: { stale?: boolean; total?: boolean; last?: boolean } = {}) => {
    const fade = cn("transition-opacity duration-150", opts.stale && recounting && "opacity-35");
    return (
      <div role="row" className={cn(COLS, "items-baseline py-3.5", opts.total ? "mt-3 border-t-2 border-ink pt-5" : !opts.last && "border-b border-rule")}>
        <h3 role="rowheader" className={cn("text-base font-medium lg:text-lg", opts.total && "text-lg font-semibold")}>
          {name}
        </h3>
        <span role="cell" className={cn("condensed text-right", opts.total ? "text-2xl" : "text-xl", fade)}>
          {/* The head of the column says the unit where there is a head. */}
          {saved !== null && <Qty q={u.q(saved)} sign={Math.round(saved / u.grain) > 0 ? "−" : ""} unitClass="lg:sr-only" />}
        </span>
        <span role="cell" className={cn("whitespace-nowrap text-right text-sm max-lg:col-start-2 max-lg:text-quiet lg:text-base", opts.total && "lg:text-lg lg:font-medium", fade)}>
          {saved !== null && (
            <>
              <span className="max-lg:hidden">{day(saved)}</span>
              <span className="lg:hidden">{t.report.perDay(day(saved))}</span>
            </>
          )}
        </span>
        <div role="cell" className={cn("text-pretty text-sm text-quiet max-lg:col-start-1 max-lg:row-start-2 max-lg:pt-1", saved === null && "max-lg:col-span-2")}>
          {takes}
        </div>
      </div>
    );
  };

  return (
    <Section id="ways" title={t.levers.title} note={t.levers.note} className="mt-14 sm:mt-14">
      <div role="table" aria-label={t.levers.title} aria-busy={recounting} className="mt-5">
        <div role="row" className={cn(COLS, "border-b border-rule pb-2 text-xs text-quiet max-lg:sr-only")}>
          <span role="columnheader">{t.levers.way}</span>
          <span role="columnheader" className="text-right">
            {f.inUnit(t.levers.metres, u.name)}
          </span>
          <span role="columnheader" className="text-right">
            {t.levers.worth}
          </span>
          <span role="columnheader">{t.levers.takes}</span>
        </div>

        {row(t.levers.sort, adds.sort, adds.sort === null ? t.levers.sortNone : [t.levers.sortRules[m.sortRule], t.levers.sortTakes].join(f.gap))}
        {row(t.levers.order, adds.order, done ? t.levers.orderDone : [t.levers.orderTakes, ...(adds.sort === null ? [] : [t.levers.orderSort])].join(f.gap))}

        {row(
          t.levers.carts,
          adds.carts,
          batching.available ? (
            <>
              <Rich
                text={one ? t.levers.cartsOne : t.levers.cartsTakes}
                parts={{
                  orders: (
                    <Editable label={t.levers.ordersField} value={t.levers.orders(params.cartOrders)} say={f.int(params.cartOrders)}>
                      <Field label={t.levers.ordersField}>
                        <NumberField className={field} label={t.levers.ordersField} value={params.cartOrders} min={1} max={12} step={1} onChange={(v) => setParams({ cartOrders: Math.round(v) })} />
                      </Field>
                    </Editable>
                  ),
                  window: (
                    <Editable label={t.levers.windowField} value={t.levers.minutes(params.batchWindowMin)} say={`${f.int(params.batchWindowMin)} ${t.levers.minutesUnit}`}>
                      <Field label={t.levers.windowField}>
                        <NumberField className={field} label={t.levers.windowField} unit={t.levers.minutesUnit} value={params.batchWindowMin} min={5} max={120} step={5} onChange={(v) => setParams({ batchWindowMin: Math.round(v) })} />
                      </Field>
                    </Editable>
                  ),
                }}
              />
              {!one && params.batchWindowMin > 60 && f.gap + t.levers.cartsWait(params.batchWindowMin)}
              {!one && batching.alreadyBatched && f.gap + t.levers.cartsAlready}
            </>
          ) : (
            t.levers[batching.reason === "no-clock" ? "cartsClock" : "cartsNone"]
          ),
          { stale: true },
        )}

        {row(
          t.levers.slots,
          adds.slots,
          adds.slots === null && !recounting ? (
            t.levers.none
          ) : (
          <>
            <Rich
              text={t.levers.slotsTakes}
              parts={{
                swaps: (
                  <Editable label={t.levers.swapsField} value={t.levers.swaps(recounting ? params.maxSwaps : slotting.swaps.length)} say={f.int(params.maxSwaps)}>
                    <Field label={t.levers.swapsField}>
                      <NumberField className={field} label={t.levers.swapsField} value={params.maxSwaps} min={5} max={200} step={5} onChange={(v) => setParams({ maxSwaps: Math.round(v) })} />
                    </Field>
                  </Editable>
                ),
              }}
            />{" "}
            <Button variant="text" className="font-normal" aria-expanded={open} aria-controls="swaps" onClick={() => setOpen(!open)}>
              {open ? t.levers.hideSwaps : t.levers.showSwaps}
            </Button>
            {slotting.cut && !recounting && f.stop + f.gap + t.levers.cut}
          </>
          ),
          { stale: true, last: true },
        )}

        {open && adds.slots !== null && (
          <div id="swaps" className="animate-settle border-t border-rule pb-6 pt-4">
            <p className="max-w-[90ch] text-pretty text-sm text-quiet">{slotting.swaps.length ? [t.levers.swapNote, t.counted.sameLog, ...(slotting.exact === false ? [t.levers.estimates] : [])].join(f.gap) : t.levers.none}</p>
            {slotting.swaps.length > 0 && <Download label={t.lists.download} fileName={t.lists.swapsFile} rows={() => swapList(counted, t)} className="mt-2" />}
            {slotting.swaps.length > 0 && <Swaps counted={counted} />}
          </div>
        )}

        {row(t.levers.all, adds.all, [fill(t.levers.allTakes, { ways: t.levers.allOf[m.combinedUses], share: f.percent(adds.all / m.walked) }), ...(m.combinedUses === "carts" && slotting.swaps.length ? [t.levers.allCarts] : [])].join(f.gap), { stale: true, total: true })}
      </div>
    </Section>
  );
}

/** The list, and the two places of the swap in hand on the plan beside it. */
function Swaps({ counted }: { counted: Counted }) {
  const { t, f } = useT();
  const { swaps } = counted.result.slotting;
  const { layout, stops } = counted.input;
  const [at, setAt] = useState(0);
  const now = swaps[Math.min(at, swaps.length - 1)];
  const marks = useMemo(() => [now.a, now.b].map((code) => ({ stop: stops[code], label: code })), [now, stops]);
  const labels = useFloorLabels(layout.crossAisles.length);
  const { shift } = counted;
  const items = useMemo(() => itemsMoved(swaps, counted.input.picks), [swaps, counted]);
  const metres = useMemo(() => swapMetres(swaps), [swaps]);
  return (
    <div className="mt-4 grid items-start gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="lg:order-last">
        {/* Before the first pick: the racks as busy as the whole log made them, and no walking over them. */}
        <Floor shift={shift} time={shift.span[0] - 1} tint aisleNames={counted.aisleNames} labels={labels} marks={marks} marksLinked className="w-full" />
        <p className="mt-2 text-sm text-quiet">{t.floor.legendTint}</p>
      </div>
      <ol className="max-h-[460px] overflow-y-auto overscroll-contain" aria-label={t.levers.slots}>
        {swaps.map((s, i) => (
          <li key={`${s.a} ${s.b}`} className="border-b border-rule last:border-b-0">
            <button
              type="button"
              aria-pressed={s === now}
              className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-2 px-2 py-2.5 text-left text-sm -outline-offset-2 transition-colors duration-150 hover:bg-ink/6 aria-pressed:bg-ink/8"
              onClick={() => setAt(i)}
              onFocus={() => setAt(i)}
              onPointerEnter={(e) => e.pointerType === "mouse" && setAt(i)}
            >
              <span>
                <Rich text={t.levers.swap} parts={{ a: <b className="whitespace-nowrap font-semibold">{s.a}</b>, b: <b className="whitespace-nowrap font-semibold">{s.b}</b> }} />
                <span className="block text-xs text-quiet">{t.levers.visits(s.aVisits, s.bVisits)}</span>
                {(items[i].a || items[i].b) && <span className="block break-words text-xs text-quiet">{f.pair(t.check.roles.sku, f.list([items[i].a || "?", items[i].b || "?"]))}</span>}
              </span>
              <span className="font-medium">−{f.metres(metres[i], "m").text}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
