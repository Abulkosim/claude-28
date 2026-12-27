import type { ReactNode } from "react";
import type { Doubt } from "../data";
import { useT } from "../i18n";
import { NB } from "../format";

/** What each doubt says, in the reader's words. */
export function useDoubts() {
  const { t, f } = useT();
  const hold = (s: string) => s.replace(/ /g, NB);
  return (d: Doubt) => t.doubts[d.kind]({ n: d.n ?? 0, m: d.m ?? 0, example: hold(d.example ?? ""), values: f.list((d.values ?? []).map((v) => hold(v) || t.check.rowsBlank)), reason: d.reason, used: d.values?.[0] });
}

/** Plain lines in ink. Red is for wasted metres. */
export function DoubtLines({ doubts, className = "text-ink", action }: { doubts: Doubt[]; className?: string; action?: (d: Doubt) => ReactNode }) {
  const say = useDoubts();
  return doubts.map((d) => (
    <p key={d.kind + (d.example ?? "")} className={className}>
      {say(d)}
      {action?.(d)}
    </p>
  ));
}
