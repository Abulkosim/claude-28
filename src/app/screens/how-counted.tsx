import type { ReactNode } from "react";
import type { Counted } from "../data";
import { fill, useT } from "../i18n";
import { useStore } from "../store";
import { Button } from "../ui/button";
import { Section } from "./parts";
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
  const c = counted.result.counts;
  const item = (term: string, text: ReactNode) => (
    <div>
      <dt className="font-semibold">{term}</dt>
      <dd className="text-quiet">{text}</dd>
    </div>
  );
  return (
    <Section title={t.counted.title} note={t.counted.log(c.tours, c.picks, c.pickers, c.locations)}>
      <div className="mt-6 grid gap-x-16 gap-y-10 text-sm lg:grid-cols-2">
        <dl className="grid max-w-[64ch] content-start gap-4">
          {item(t.counted.walkedTerm, t.counted.walked)}
          {item(t.counted.bestTerm, t.counted.best + f.gap + proven)}
          {item(t.counted.wastedTerm, t.counted.wasted)}
        </dl>
        <div className="grid max-w-[64ch] content-start gap-6">
          <div>
            <h3 className="font-semibold">{t.counted.limits}</h3>
            <ul className="mt-1 grid gap-1.5 text-quiet">
              {t.counted.limitList.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="font-semibold">{t.check.skipped}</h3>
            <div className="mt-1 text-quiet">
              <Skipped issues={counted.issues} unknown={counted.unknown} />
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
