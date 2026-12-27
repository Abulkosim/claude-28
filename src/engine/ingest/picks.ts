import type { ColumnMapping, Issue, Pick, PicksBuild, Role, Table } from "../types";
import { parseQuantities } from "./quantity";
import { idColumn } from "./ids";
import { keeper } from "./rows";
import { clockReader, TimeReader } from "./time";
import { newestFirst } from "./tours";

const DAY = 86_400_000;

/** False when no row has a time of day, so the log only has the order of its rows. */
export function hasClock(table: Table, mapping: ColumnMapping): boolean {
  const cells = (c: number | null) => (c === null ? null : table.rows.map((r) => r[c] ?? ""));
  const [time, date] = [cells(mapping.time), mapping.date === mapping.time ? null : cells(mapping.date)];
  const ticks = (r: TimeReader) => r.withTime > 0 && !r.midnightOnly;
  return (!!time && ticks(clockReader(time, date !== null))) || (!!date && ticks(new TimeReader(date)));
}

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
 * several joined with "-". Rows that are not picks give "" too. This is what `guessLocationPattern` should see.
 */
export function locationValues(table: Table, mapping: ColumnMapping): string[] {
  const parts = partsOf(mapping);
  const kept = keeper(mapping);
  if (parts) return table.rows.map((r) => (kept(r) ? joinParts(r, parts) : ""));
  const c = mapping.loc;
  return table.rows.map((r) => (c === null || !kept(r) ? "" : (r[c] ?? "").trim()));
}

/**
 * Rows to picks. A row without a location or with a time that can't be read
 * is left out and counted. So is a row with a negative quantity, a return,
 * unless most of them are negative. A quantity that can't be read counts as 1.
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
  const { locParts: _, rows: filter, ...roles } = mapping;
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
  const time = timeCells && clockReader(timeCells, dateCells !== null);
  const date = dateCells && new TimeReader(dateCells);
  const orders = idColumn(table, mapping, "order")?.values;
  const pickers = idColumn(table, mapping, "picker")?.values;
  const tours = idColumn(table, mapping, "tour")?.values;
  const dateHasClock = !!date && date.withTime > 0 && !date.midnightOnly;
  const timeHasDate = !!time && time.withDate > 0.5;
  const anyClock = (!!time && time.withTime > 0 && !time.midnightOnly) || dateHasClock;
  const qty = column("qty");
  const quantities = qty && parseQuantities(qty);
  const kept = keeper(mapping);
  const left = { filtered: 0, returns: { count: 0, example: "" }, stray: { count: 0, example: "" }, flipped: 0 };
  if (quantities) {
    // A few below zero are returns. When most are, the file counts what leaves the shelf.
    const counted = quantities.filter((_, i) => kept(rows[i]));
    const below = counted.filter((q) => q < 0).length;
    if (below > counted.filter((q) => q > 0).length) {
      left.flipped = below;
      quantities.forEach((q, i) => (quantities[i] = Math.abs(q)));
    }
  }

  const picks: Pick[] = [];
  const lastTod = new Map<string, { tod: number; day: number }>();
  const perDay = new Map<number, number>();
  const tick = Math.min(1000, Math.floor((DAY - 1000) / Math.max(1, rows.length)));
  let lowestDay = 0;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!r.some((c) => c.trim() !== "")) continue;
    if (!kept(r)) {
      left.filtered++;
      continue;
    }
    const row = firstRow + i;
    if (r.length <= lastUsed) issues.add("short-row", row, r.join(table.meta.delimiter ?? " "));
    const loc = locations[i];
    if (!loc) {
      if (locCols.length && r.length > Math.min(...locCols)) issues.add("empty-location", row, r.filter((c) => c.trim()).join(" "));
      continue;
    }
    if (quantities && quantities[i] < 0) {
      left.returns.count++;
      left.returns.example ||= qty![i];
      continue;
    }
    const picker = pickers?.[i] ?? "";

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
      if (Number.isNaN(x)) issues.add("bad-quantity", row, qty[i]);
      else q = x;
    }
    picks.push({ row, t, picker, order: orders?.[i] ?? "", tour: tours?.[i] ?? "", loc, sku: col(r, "sku"), qty: q });
  }
  if (time || date) dropStray(picks, left.stray, (p) => new Date(p.t).toISOString().slice(0, 10));
  if (lowestDay < 0) for (const p of picks) p.t -= lowestDay;

  if (!anyClock && (time || date) && newestFirst(picks.map((p) => ({ row: p.row, t: Math.floor(p.t / DAY) })))) {
    // Newest day first: the rows inside a day run backwards too.
    for (const p of picks) {
      const day = Math.floor(p.t / DAY) * DAY;
      p.t = day + (perDay.get(day)! - 1) * tick - (p.t - day);
    }
  }
  if (anyClock) carryOverMidnight(picks);

  const dated = timeHasDate || !date ? time : date;
  return { picks, issues: issues.list(), timeFormat: dated?.label ?? null, clock: anyClock, left };
}

const FAR = 30 * DAY;

/** Takes out the few rows dated more than a month from every other pick. One of them would make a shift last ten years. */
function dropStray(picks: Pick[], stray: { count: number; example: string }, say: (p: Pick) => string): void {
  if (picks.length < 20) return;
  const byTime = [...picks].sort((a, b) => a.t - b.t);
  const most = Math.max(1, Math.floor(picks.length * 0.01));
  const out = new Set<Pick>();
  for (let i = 0; i < byTime.length; ) {
    let j = i + 1;
    while (j < byTime.length && byTime[j].t - byTime[j - 1].t <= FAR) j++;
    if (j - i <= most) for (; i < j; i++) out.add(byTime[i]);
    i = j;
  }
  if (!out.size || out.size > most) return;
  stray.count = out.size;
  stray.example = say(picks.find((p) => out.has(p))!);
  let n = 0;
  for (const p of picks) if (!out.has(p)) picks[n++] = p;
  picks.length = n;
}

/**
 * A night shift is often filed under the day it began, so 00:10 on the 24th
 * comes after 23:50 on the 24th. Within one picker's rows of one date, a
 * single step back of more than half a day is midnight.
 */
function carryOverMidnight(picks: Pick[]): void {
  const inOrder = newestFirst(picks) ? [...picks].reverse() : picks;
  const groups = new Map<string, Pick[]>();
  for (const p of inOrder) {
    const key = `${Math.floor(p.t / DAY)}|${p.picker}`;
    const g = groups.get(key);
    if (g) g.push(p);
    else groups.set(key, [p]);
  }
  for (const g of groups.values()) {
    let at = 0;
    let jumps = 0;
    let back = 0;
    for (let i = 1; i < g.length; i++) {
      const d = g[i - 1].t - g[i].t;
      if (d > DAY / 2) {
        jumps++;
        at = i;
      } else if (d > 60_000) back++;
    }
    // More than one jump, or rows out of order: the file is sorted by something else.
    if (jumps === 1 && back <= g.length * 0.05) for (let i = at; i < g.length; i++) g[i].t += DAY;
  }
}
