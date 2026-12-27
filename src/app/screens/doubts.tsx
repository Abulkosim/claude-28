import type { Doubt } from "../data";
import { useT } from "../i18n";
import { NB } from "../format";

/** What each doubt says, in the reader's words. */
export function useDoubts() {
  const { t } = useT();
  return (d: Doubt) => t.doubts[d.kind]({ n: d.n ?? 0, m: d.m ?? 0, example: (d.example ?? "").replace(/ /g, NB) });
}

/** Plain lines in ink. Red is for wasted metres. */
export function DoubtLines({ doubts, className = "text-ink" }: { doubts: Doubt[]; className?: string }) {
  const say = useDoubts();
  return doubts.map((d) => (
    <p key={d.kind + (d.example ?? "")} className={className}>
      {say(d)}
    </p>
  ));
}

/** The two that matter most beside a headline: what the person chose to count with comes first. */
export const main = (doubts: Doubt[], lostSaid: boolean) => doubts.filter((d) => !(lostSaid && d.kind === "many-left-out")).slice(0, 2);
