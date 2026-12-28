import type { Issue, FloorBuild } from "../../engine/types";
import { leftOut } from "../cause";
import type { Doubt } from "../data";
import { fill, useT } from "../i18n";

/** What was left out of the count, in one sentence and a short list. */
export function Skipped({ issues, unknown, doubts, lost }: { issues: Issue[]; unknown: FloorBuild["unknown"]; doubts: Doubt[]; lost: number }) {
  const { t } = useT();
  const rest = leftOut({ issues, doubts, lost });
  const others = (["returns", "stray", "filtered", "copies", "other"] as const).filter((k) => rest[k] > 0);
  const codes = unknown
    .slice(0, 4)
    .map((u) => `${u.code} (${u.count})`)
    .join(", ");
  const more = unknown.length > 4 ? ` +${unknown.length - 4}` : "";
  const misfits = issues.some((i) => i.kind === "bad-location");
  if (!issues.length && !unknown.length && !lost) return <p>{t.check.skippedNone}</p>;
  return (
    <>
      {lost > 0 && <p>{t.check.skippedRows(lost)}</p>}
      <ul className="mt-1 grid gap-1">
        {issues.map((i) => (
          <li key={i.kind}>
            {t.check.issues[i.kind](i.count)}
            <span className="break-words text-quiet"> ({i.kind === "bad-location" && codes ? codes + more : t.check.example(i.row, i.example)})</span>
          </li>
        ))}
        {others.map((k) => (
          <li key={k}>{t.check.issues[k](rest[k])}</li>
        ))}
        {unknown.length > 0 && !misfits && (
          <li className="break-words">
            {fill(t.check.unknown, { codes })}
            {more}
          </li>
        )}
      </ul>
    </>
  );
}
