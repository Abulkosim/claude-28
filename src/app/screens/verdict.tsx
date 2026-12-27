import { Rich, useT } from "../i18n";
import type { Counted } from "../data";
import { CLOSE, NOTHING, worth } from "../money";
import { useStore } from "../store";
import { Button } from "../ui/button";
import { AssumeFields, Editable, Qty } from "./parts";
import { HowCounted } from "./how-counted";
import { Levers } from "./levers";
import { Pickers } from "./pickers";
import { Stage } from "./stage";
import { Trips } from "./trips";

export function Verdict({ counted }: { counted: Counted }) {
  return (
    <main className="page-x animate-appear pb-24">
      <Sentence counted={counted} />
      <Stage key={counted.opened.id + counted.shift.span.join()} counted={counted} />
      <Levers counted={counted} />
      <Trips counted={counted} />
      <Pickers counted={counted} />
      <HowCounted counted={counted} />
    </main>
  );
}

function Sentence({ counted }: { counted: Counted }) {
  const { t, f } = useT();
  const a = useStore((s) => s.assumptions);
  const setDialog = useStore((s) => s.setDialog);
  const { metres, counts } = counted.result;
  const wasted = metres.walked - metres.best;
  const over = metres.best > 0 ? wasted / metres.best : 0;
  const close = over < CLOSE;
  const nothing = wasted < NOTHING;
  const w = worth(wasted, counts.days, a);

  return (
    <div className="pt-6 sm:pt-7">
      <h1 className="verdict text-balance">
        <Rich text={t.verdict.walked(counts.days)} parts={{ walked: <Qty q={f.metres(metres.walked)} /> }} />
        <span className="block">
          {nothing ? (
            t.verdict.none
          ) : close ? (
            <Rich text={t.verdict.close} parts={{ over: f.percent(Math.max(over, 0.001)) }} />
          ) : (
            <Rich
              text={t.verdict.wasted}
              parts={{
                wasted: (
                  <span className="text-waste">
                    <Qty q={f.metres(wasted)} />
                  </span>
                ),
              }}
            />
          )}
        </span>
      </h1>
      {!nothing && (
        <p className="mt-4 max-w-[110ch] text-base text-quiet">
          <Rich
            text={t.verdict.money}
            parts={{
              hours: <span className="whitespace-nowrap font-medium text-ink">{f.duration(w.seconds)}</span>,
              speed: (
                <Editable label={t.assume.speed} value={`${f.plain(a.speed)} ${f.units.speed}`}>
                  <AssumeFields only="speed" />
                </Editable>
              ),
              money: <span className="whitespace-nowrap font-medium text-ink">{f.sum(w.perDay, a.currency)}</span>,
              rate: (
                <Editable label={t.assume.rate} value={f.money(a.rate, a.currency)}>
                  <AssumeFields only="rate" />
                </Editable>
              ),
              year: <span className="whitespace-nowrap font-medium text-ink">{f.sum(w.perYear, a.currency)}</span>,
              days: (
                <Editable label={t.assume.days} value={t.verdict.workdays(a.days)}>
                  <AssumeFields only="days" />
                </Editable>
              ),
            }}
          />
        </p>
      )}
      {counted.opened.sample && (
        <p className="mt-2 max-w-[125ch] text-sm text-quiet">
          <Rich
            text={t.verdict.sample}
            parts={{
              open: (
                <Button variant="text" onClick={() => setDialog("open")} className="inline whitespace-normal text-left text-sm font-normal">
                  {t.verdict.sampleOpen}
                </Button>
              ),
            }}
          />
        </p>
      )}
    </div>
  );
}
