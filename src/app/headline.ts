import type { AuditResult } from "../engine/types";
import type { Format } from "./format";
import type { Dict } from "./i18n";
import { CLOSE, isNothing } from "./money";

/** The two sentences of the verdict, for the page, the report and its text copy. */
export function headline(t: Dict, f: Format, { metres: m, counts }: Pick<AuditResult, "metres" | "counts">) {
  const wasted = m.walked - m.best;
  const over = m.best > 0 ? wasted / m.best : 0;
  const nothing = isNothing(m);
  const close = !nothing && over < CLOSE;
  const none = wasted < 0.5;
  const first = none ? t.verdict.noneTitle(counts.days) : nothing ? t.verdict.almostTitle(counts.days) : t.verdict.walked(counts.days);
  const second = none ? t.verdict.noneSize : nothing ? t.verdict.almostSize : close ? t.verdict.close : t.verdict.wasted;
  // "Within" has to hold, so it is rounded up.
  return { first, second, nothing, red: !nothing && !close, over: f.percent(nothing ? Math.ceil(over * 1000) / 1000 : over) };
}
