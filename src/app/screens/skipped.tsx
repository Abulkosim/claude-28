import type { Issue, FloorBuild } from "../../engine/types";
import { useT } from "../i18n";
import { fill } from "../i18n";

/** What was left out of the count, in one sentence and a short list. */
export function Skipped({ issues, unknown }: { issues: Issue[]; unknown: FloorBuild["unknown"] }) {
  const { t } = useT();
  // A quantity we couldn't read still counts as one pick, so that row was not skipped.
  const lost = issues.filter((i) => i.kind !== "bad-quantity").reduce((n, i) => n + i.count, 0);
  const codes = unknown
    .slice(0, 4)
    .map((u) => `${u.code} (${u.count})`)
    .join(", ");
  const more = unknown.length > 4 ? ` +${unknown.length - 4}` : "";
  const misfits = issues.some((i) => i.kind === "bad-location");
  if (!issues.length && !unknown.length) return <p>{t.check.skippedNone}</p>;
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
