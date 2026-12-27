import type { ColumnMapping, Issue, Pick, PicksBuild, Role, Table } from "../types";
import { parseQuantities } from "./quantity";
import { TimeReader } from "./time";

const DAY = 86_400_000;

/** Collects one Issue per kind: the first example and how many. */
export class Issues {
  private found = new Map<Issue["kind"], Issue>();
  add(kind: Issue["kind"], row: number, example: string, count = 1): void {
    const seen = this.found.get(kind);
    if (seen) seen.count += count;
    else this.found.set(kind, { kind, row, count, example });
  }
  list(): Issue[] {
    return [...this.found.values()];
  }
}

/** Joined text of a location spread over several columns. "" when every part is blank. */
function joinParts(row: string[], parts: number[]): string {
  const cells = parts.map((c) => (row[c] ?? "").trim());
  return cells.some(Boolean) ? cells.join("-") : "";
}

const partsOf = (m: ColumnMapping): number[] | null => (m.loc === null && m.locParts && m.locParts.length > 1 ? m.locParts : null);

/**
 * The location text of every row, "" where there is none: one column, or
 * several joined with "-". This is what `guessLocationPattern` should see.
 */
export function locationValues(table: Table, mapping: ColumnMapping): string[] {
  const parts = partsOf(mapping);
  if (parts) return table.rows.map((r) => joinParts(r, parts));
  const c = mapping.loc;
  return table.rows.map((r) => (c === null ? "" : (r[c] ?? "").trim()));
}

/**
 * Rows to picks. A row without a location or with a time that can't be read
 * is left out and counted. A quantity that can't be read counts as 1.
 */
export function buildPicks(table: Table, mapping: ColumnMapping): PicksBuild {
  const issues = new Issues();
  const { rows, headers } = table;
  const firstRow = table.meta.headerRow + 2;
  const col = (r: string[], role: Role): string => {
    const c = mapping[role];
    return c === null ? "" : (r[c] ?? "").trim();
  };

  const locations = locationValues(table, mapping);
  const locCols = partsOf(mapping) ?? (mapping.loc === null ? [] : [mapping.loc]);
  const { locParts: _, ...roles } = mapping;
  const used = [...new Set([...Object.values(roles).filter((c): c is number => c !== null), ...locCols])];
  const names = new Set(used.map((c) => headers[c]).filter(Boolean));
  for (const name of names) {
    const same = headers.filter((h) => h === name).length;
    if (same > 1) issues.add("duplicate-header", table.meta.headerRow + 1, name, same - 1);
  }
  const lastUsed = Math.max(-1, ...used);

  const column = (role: Role) => (mapping[role] === null ? null : rows.map((r) => col(r, role)));
  const timeCells = column("time");
  const dateCells = mapping.date === mapping.time ? null : column("date");
  let time = timeCells && new TimeReader(timeCells);
  const date = dateCells && new TimeReader(dateCells);
  // 060512 beside a date column is 06:05:12.
  if (time && date && time.withTime < 0.5) {
    const hms = new TimeReader(timeCells!, { hms: true });
    if (hms.fit > 0) time = hms;
  }
  const dateHasClock = !!date && date.withTime > 0 && !date.midnightOnly;
  const timeHasDate = !!time && time.withDate > 0.5;
  const anyClock = (!!time && time.withTime > 0 && !time.midnightOnly) || dateHasClock;
  const qty = column("qty");
  const quantities = qty && parseQuantities(qty);

  const picks: Pick[] = [];
  const lastTod = new Map<string, { tod: number; day: number }>();
  const perDay = new Map<number, number>();
  const tick = Math.min(1000, Math.floor((DAY - 1000) / Math.max(1, rows.length)));
  let lowestDay = 0;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!r.some((c) => c.trim() !== "")) continue;
    const row = firstRow + i;
    if (r.length <= lastUsed) issues.add("short-row", row, r.join(table.meta.delimiter ?? " "));
    const loc = locations[i];
    if (!loc) {
      if (locCols.length && r.length > Math.min(...locCols)) issues.add("empty-location", row, r.filter((c) => c.trim()).join(" "));
      continue;
    }
    const picker = col(r, "picker");

    let t = picks.length * 1000;
    if (time || date) {
      const okTime = time ? time.read(timeCells![i]) : false;
      let day = okTime ? time!.day : NaN;
      let tod = okTime ? time!.tod : NaN;
      if (date && Number.isNaN(day) && date.read(dateCells![i])) {
        day = date.day;
        if (!time || Number.isNaN(tod)) tod = date.tod;
      }
      const undated = !date && !!time && !timeHasDate;
      if (Number.isNaN(day) && undated && !Number.isNaN(tod)) {
        // Only a clock. A jump of more than half a day in one picker's rows is midnight.
        const before = lastTod.get(picker);
        day = before?.day ?? 0;
        if (before && before.tod - tod > DAY / 2) day += DAY;
        else if (before && tod - before.tod > DAY / 2) day -= DAY;
        lowestDay = Math.min(lowestDay, day);
        lastTod.set(picker, { tod, day });
      }
      // Beside a date, a clock we can't read is a time we don't know. A blank clock in a file that has clocks, too.
      const lostClock = !!date && !!time && !okTime && anyClock;
      if (Number.isNaN(day) || lostClock) {
        issues.add("bad-time", row, [dateCells?.[i], timeCells?.[i]].filter(Boolean).join(" "));
        continue;
      }
      if (!anyClock) {
        // Dates without times: keep the order of the file inside each day.
        const k = perDay.get(day) ?? 0;
        perDay.set(day, k + 1);
        tod = k * tick;
      }
      t = day + (Number.isNaN(tod) ? 0 : tod);
    }

    let q = 1;
    if (qty && qty[i] !== "") {
      const x = quantities![i];
      if (Number.isNaN(x) || x < 0) issues.add("bad-quantity", row, qty[i]);
      else q = x;
    }
    picks.push({ row, t, picker, order: col(r, "order"), tour: col(r, "tour"), loc, sku: col(r, "sku"), qty: q });
  }
  if (lowestDay < 0) for (const p of picks) p.t -= lowestDay;

  const dated = timeHasDate || !date ? time : date;
  return { picks, issues: issues.list(), timeFormat: dated?.label ?? null };
}
