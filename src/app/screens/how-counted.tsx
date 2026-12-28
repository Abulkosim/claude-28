import { hasDates, type Counted } from "../data";
import { sameDay } from "../format";
import { fill, Rich, useT } from "../i18n";
import { useStore } from "../store";
import { Button } from "../ui/button";
import { DoubtLines } from "./doubts";
import { Section, useBasis } from "./parts";
import { Skipped } from "./skipped";

export function useProven(counted: Counted) {
  const { t, f } = useT();
  const s = counted.result.exactShare;
  return s >= 1 ? t.counted.provenAll : fill(t.counted.provenSome, { share: f.percent(s) });
}

export function HowCounted({ counted }: { counted: Counted }) {
  const { t, f } = useT();
  const recheck = useStore((s) => s.recheck);
  const proven = useProven(counted);
  const basis = useBasis(counted);
  const c = counted.result.counts;
  const term = (name: string) => ({ term: <span className="font-medium text-ink">{name}</span> });
  return (
    <Section title={t.counted.title}>
      <div className="mt-4 grid gap-x-16 gap-y-8 text-sm text-quiet lg:grid-cols-2">
        <div className="grid max-w-[64ch] content-start gap-3">
          <p>
            <Rich text={t.counted.walked} parts={term(t.counted.walkedTerm)} />
            {f.gap}
            {basis}
          </p>
          <p>
            <Rich text={t.counted.best} parts={term(t.counted.bestTerm)} />
            {f.gap}
            {proven}
          </p>
          <p>
            <Rich text={t.counted.wasted} parts={term(t.counted.wastedTerm)} />
          </p>
          <p>{t.counted.sameLog}</p>
          {!counted.noClock && hasDates(c.spanStart) && (c.days > 1 || !sameDay(c.spanStart, c.spanEnd)) && <p>{t.counted.days}</p>}
        </div>
        <div className="grid max-w-[64ch] content-start gap-6">
          <div>
            <h3 className="font-medium text-ink">{t.counted.limits}</h3>
            <ul className="mt-1 grid gap-1.5">
              {t.counted.limitList.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </div>
          {counted.doubts.length > 0 && (
            <div>
              <h3 className="font-medium text-ink">{t.counted.reading}</h3>
              <DoubtLines doubts={counted.doubts} className="mt-1" />
            </div>
          )}
          <div id="skipped" className="scroll-mt-6">
            <h3 className="font-medium text-ink">{t.check.skipped}</h3>
            <p className="mt-1">{t.counted.log(c.tours, c.picks, c.pickers, c.locations)}</p>
            <div className="mt-1">
              <Skipped issues={counted.issues} unknown={counted.unknown} doubts={counted.doubts} lost={counted.lost} />
            </div>
            <Button variant="text" className="mt-3 font-normal" onClick={() => void recheck()}>
              {t.counted.reread}
            </Button>
          </div>
        </div>
      </div>
    </Section>
  );
}
