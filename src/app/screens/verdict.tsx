import type { ReactNode } from "react";
import { unread } from "../cause";
import type { Counted } from "../data";
import { fill, Rich, useT } from "../i18n";
import { CLOSE, MANY_LOST, moneyText, NOTHING, worth } from "../money";
import { pageTop, quickScroll } from "../scroll";
import { useStore, type View } from "../store";
import { Button } from "../ui/button";
import { Segmented } from "../ui/toggle-group";
import { DoubtLines } from "./doubts";
import { HowCounted } from "./how-counted";
import { Levers } from "./levers";
import { AssumeFields, Editable, Qty, useAssumptions, useUnit } from "./parts";
import { Pickers } from "./pickers";
import { Stage } from "./stage";
import { Trips } from "./trips";
import { main } from "./trust";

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

const jump = (id: string) => {
  const el = document.getElementById(id);
  if (el) quickScroll(pageTop(el) - 24);
};

function Jump({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Button variant="text" onClick={() => jump(to)} className="inline whitespace-normal text-left text-base font-normal">
      {children}
    </Button>
  );
}

function Sentence({ counted }: { counted: Counted }) {
  const { t, f } = useT();
  const a = useAssumptions();
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const { metres, counts } = counted.result;
  const { q } = useUnit(counted);
  // The waste of a long walk can be short, so in the headline it picks its own unit.
  const head = (m: number) => (metres.walked < 2000 ? q(m) : f.metres(m));
  const wasted = metres.walked - metres.best;
  const over = metres.best > 0 ? wasted / metres.best : 0;
  const close = over < CLOSE;
  const nothing = wasted < NOTHING;
  const w = worth(wasted, counts.days, a);
  const saved = metres.walked - metres.combined;
  const { opened } = counted;
  const lost = unread(counted);
  const many = lost / opened.rows > MANY_LOST;

  return (
    <div data-headline className="grid gap-x-12 pt-4 lg:grid-cols-[minmax(0,1fr)_auto]">
      <h1 className="verdict max-sm:text-wrap sm:text-balance">
        {nothing ? t.verdict.noneTitle(counts.days) : <Rich text={t.verdict.walked(counts.days)} parts={{ walked: <Qty q={head(metres.walked)} /> }} />}
        <span className="block">
          {nothing ? (
            <Rich text={wasted < 0.5 ? t.verdict.noneZero : t.verdict.noneSize} parts={{ walked: <Qty q={head(metres.walked)} />, wasted: <Qty q={head(wasted)} /> }} />
          ) : close ? (
            <Rich text={t.verdict.close} parts={{ over: f.percent(Math.max(over, 0.001)) }} />
          ) : (
            <Rich text={t.verdict.wasted} parts={{ wasted: <Qty q={head(wasted)} className="text-waste" /> }} />
          )}
        </span>
      </h1>
      <div className="mt-3 grid gap-1 text-base text-quiet lg:col-span-2 lg:row-start-2">
        {many && (
          <p className="text-ink">
            {t.verdict.skipped(lost, opened.rows)}
            {f.gap}
            <Jump to="skipped">{t.verdict.skippedLink}</Jump>
          </p>
        )}
        <DoubtLines doubts={main(counted.doubts, many)} />
        {!nothing && (
          <p>
            <Rich
              text={moneyText(t, counts)}
              parts={{
                hours: <span className="whitespace-nowrap font-medium text-ink">{f.duration(w.seconds)}</span>,
                speed: (
                  <Editable label={t.assume.speed} value={`${f.plain(a.speed)}\u00a0${f.units.speed}`}>
                    <AssumeFields only="speed" />
                  </Editable>
                ),
                money: <span className="whitespace-nowrap font-medium text-ink">{f.sum(w.perDay, a.currency)}</span>,
                rate: (
                  <Editable label={t.assume.rate} value={f.money(a.rate, a.currency)}>
                    <AssumeFields only="rate" />
                  </Editable>
                ),
                year: <span className="whitespace-nowrap font-medium text-ink">{f.about(w.perYear, a.currency)}</span>,
                days: (
                  <Editable label={t.assume.days} value={t.verdict.workdays(a.days)} say={f.int(a.days)}>
                    <AssumeFields only="days" />
                  </Editable>
                ),
              }}
            />
          </p>
        )}
        {saved - wasted > 100 && (
          <p>
            <Jump to="ways">{fill(nothing ? t.verdict.moreNone : t.verdict.more, { saved: q(saved).text })}</Jump>
          </p>
        )}
      </div>
      {!nothing && (
        <Segmented<View>
          large
          label={t.view.label}
          value={view}
          onChange={setView}
          className="max-lg:mt-2 lg:col-start-2 lg:row-start-1 lg:mb-1 lg:self-end"
          options={[
            { value: "walked", label: t.view.walked },
            { value: "best", label: t.view.best },
          ]}
        />
      )}
    </div>
  );
}
