import { useMemo, useState, type ReactNode } from "react";
import type { Counted } from "../data";
import { Rich, useT } from "../i18n";
import { NOTHING, worth } from "../money";
import { useStore } from "../store";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { NumberField } from "../ui/number-field";
import { Editable, Field, Plan, Qty, Section } from "./parts";

/** The columns of the ledger, shared by its head and its rows. */
const COLS = "grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 lg:grid-cols-[minmax(0,1.25fr)_9.5rem_8.5rem_minmax(0,1.35fr)] lg:gap-x-8";

export function Levers({ counted }: { counted: Counted }) {
  const { t, f } = useT();
  const { metres: m, counts, batching, slotting } = counted.result;
  const a = useStore((s) => s.assumptions);
  const params = useStore((s) => s.params);
  const recounting = useStore((s) => s.recounting);
  const setParams = useStore((s) => s.setParams);
  const [open, setOpen] = useState(false);
  const field = "w-36 shrink-0";

  const row = (name: string, saved: number, takes: ReactNode, opts: { stale?: boolean; total?: boolean } = {}) => (
    <div role="row" className={cn(COLS, "items-baseline border-b border-rule py-4", opts.total && "border-b-0")}>
      <h3 role="rowheader" className={cn("text-base font-medium lg:text-lg", opts.total && "font-semibold")}>
        {name}
      </h3>
      <span role="cell" className={cn("condensed text-right text-xl transition-opacity duration-150", opts.stale && recounting && "opacity-35")}>
        <Qty q={f.metres(saved, "km")} sign={Math.round(saved / 100) > 0 ? "−" : ""} />
      </span>
      <span role="cell" className={cn("whitespace-nowrap text-right text-sm transition-opacity duration-150 max-lg:col-start-2 lg:text-base", opts.stale && recounting && "opacity-35")}>
        {f.sum(worth(saved, counts.days, a).perDay, a.currency)}
        <span className="text-quiet lg:hidden"> {t.report.perDay}</span>
      </span>
      <div role="cell" className="text-sm text-quiet max-lg:col-start-1 max-lg:row-start-2 max-lg:pt-1">
        {takes}
      </div>
    </div>
  );

  return (
    <Section title={t.levers.title} note={t.levers.note}>
      <div role="table" aria-label={t.levers.title} aria-busy={recounting} className="mt-5">
        <div role="row" className={cn(COLS, "border-b border-rule pb-2 text-xs text-quiet max-lg:sr-only")}>
          <span role="columnheader">{t.levers.way}</span>
          <span role="columnheader" className="text-right">
            {t.levers.metres}
          </span>
          <span role="columnheader" className="text-right">
            {t.levers.worth}
          </span>
          <span role="columnheader">{t.levers.takes}</span>
        </div>

        {row(t.levers.order, m.walked - m.best, m.walked - m.best < NOTHING ? t.levers.orderDone : t.levers.orderTakes)}

        {row(
          t.levers.carts,
          m.walked - m.batched,
          batching.available ? (
            <>
              <Rich
                text={t.levers.cartsTakes}
                parts={{
                  orders: (
                    <Editable label={t.levers.ordersField} value={t.levers.orders(params.cartOrders)}>
                      <Field label={t.levers.ordersField}>
                        <NumberField className={field} label={t.levers.ordersField} value={params.cartOrders} min={1} max={24} step={1} onChange={(v) => setParams({ cartOrders: Math.round(v) })} />
                      </Field>
                    </Editable>
                  ),
                  window: (
                    <Editable label={t.levers.windowField} value={t.levers.minutes(params.batchWindowMin)}>
                      <Field label={t.levers.windowField}>
                        <NumberField className={field} label={t.levers.windowField} unit={t.levers.minutesUnit} value={params.batchWindowMin} min={5} max={480} step={5} onChange={(v) => setParams({ batchWindowMin: Math.round(v) })} />
                      </Field>
                    </Editable>
                  ),
                }}
              />
              {batching.alreadyBatched && ` ${t.levers.cartsAlready}`}
            </>
          ) : (
            t.levers.cartsNone
          ),
          { stale: true },
        )}

        {row(
          t.levers.slots,
          m.walked - m.slotted,
          <>
            <Rich
              text={t.levers.slotsTakes}
              parts={{
                swaps: (
                  <Editable label={t.levers.swapsField} value={t.levers.swaps(recounting ? params.maxSwaps : slotting.swaps.length)}>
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
          </>,
          { stale: true },
        )}

        {open && (
          <div id="swaps" className="animate-settle border-b border-rule pb-6 pt-4">
            <p className="text-sm text-quiet">{slotting.swaps.length ? t.levers.swapNote : t.levers.none}</p>
            {slotting.swaps.length > 0 && <Swaps counted={counted} />}
          </div>
        )}

        {row(t.levers.all, m.walked - m.combined, t.levers.allTakes, { stale: true, total: true })}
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
  const plan = useMemo(() => ({ layout, stops, aisleNames: counted.aisleNames }), [layout, stops, counted.aisleNames]);
  return (
    <div className="mt-4 grid items-start gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <Plan floor={plan} marks={marks} className="w-full lg:order-last" />
      <ol className="max-h-[460px] overflow-y-auto overscroll-contain" aria-label={t.levers.slots}>
        {swaps.map((s, i) => (
          <li key={`${s.a} ${s.b}`} className="border-b border-rule last:border-b-0">
            <button
              type="button"
              aria-pressed={s === now}
              className="grid w-full grid-cols-[2rem_minmax(0,1fr)_auto] items-baseline gap-x-2 px-2 py-2.5 text-left text-sm -outline-offset-2 transition-colors duration-150 hover:bg-ink/6 aria-pressed:bg-ink/8"
              onClick={() => setAt(i)}
              onFocus={() => setAt(i)}
              onPointerEnter={(e) => e.pointerType === "mouse" && setAt(i)}
            >
              <span className="text-quiet">{f.int(i + 1)}</span>
              <span>
                <Rich text={t.levers.swap} parts={{ a: <b className="whitespace-nowrap font-semibold">{s.a}</b>, b: <b className="whitespace-nowrap font-semibold">{s.b}</b> }} />
                <span className="block text-xs text-quiet">{t.levers.visits(s.aVisits, s.bVisits)}</span>
              </span>
              <span className="font-medium">−{f.metres(s.gain, "m").text}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
