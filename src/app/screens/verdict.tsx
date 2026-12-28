import type { ReactNode } from "react";
import { unread } from "../cause";
import type { Counted } from "../data";
import { fill, Rich, useT } from "../i18n";
import { headline } from "../headline";
import { MANY_LOST, moneyText } from "../money";
import { pageTop, quickScroll } from "../scroll";
import { Button } from "../ui/button";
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
  const { metres, counts } = counted.result;
  const { q, head, worth } = useUnit(counted);
  const wasted = metres.walked - metres.best;
  const { first, second, nothing, over } = headline(t, f, counted.result);
  const w = worth(wasted, a);
  const saved = metres.walked - metres.combined;
  const { opened } = counted;
  const lost = unread(counted);
  const many = lost / opened.rows > MANY_LOST;

  return (
    <div data-headline className="pt-4">
      <h1 className="verdict max-sm:text-wrap sm:text-balance">
        <Rich text={first} parts={{ walked: <Qty q={head(metres.walked)} /> }} />
        <span className="block">
          <Rich text={second} parts={{ walked: <Qty q={head(metres.walked)} />, wasted: <Qty q={head(wasted)} className="text-waste" />, over }} />
        </span>
      </h1>
      <div className="mt-3 grid gap-1 text-base text-quiet">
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
              text={moneyText(t, counts, counted.doubts)}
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
        {saved - wasted > metres.walked * 0.01 && (
          <p>
            <Jump to="ways">{fill(nothing ? t.verdict.moreNone : t.verdict.more, { saved: q(saved).text })}</Jump>
          </p>
        )}
      </div>
    </div>
  );
}
