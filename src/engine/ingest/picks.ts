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
  const left = { filtered: 0, returns: { count: 0, example: "" }, stray: { count: 0, example: "" }, flipped: 0, copies: 0 };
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
  // Only a clock: the days are where it goes back.
  const days = anyClock && time && !dateCells && !timeHasDate ? clockDays(rows, (i) => (kept(rows[i]) && time.read(timeCells![i]) ? time.tod : NaN), pickers ?? null) : null;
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
        const before = days ? undefined : lastTod.get(picker);
        day = days ? days.at[i] * DAY : (before?.day ?? 0);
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
  if (time || date) left.copies = dropCopies(picks, anyClock ? (p) => String(p.t) : (p) => `${dateCells?.[p.row - firstRow] ?? ""}|${timeCells?.[p.row - firstRow] ?? ""}`);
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
  return { picks, issues: issues.list(), timeFormat: dated?.label ?? null, clock: anyClock, left, ...(days?.told ? { undatedDays: days.count } : {}) };
}

const HOUR = 3_600_000;

/**
 * The day of every row in a log that has clock times and no dates, or null
 * when the rows can't tell. In a file sorted by time the clock goes back only
 * where a new day starts. Sorted by picker it goes back at each picker too,
 * so there every picker is looked at alone. `told` is false when the only
 * steps back are midnights, which nobody needs to hear about.
 */
function clockDays(rows: string[][], tod: (i: number) => number, pickers: string[] | null): { at: number[]; count: number; told: boolean } | null {
  const t = rows.map((_, i) => tod(i));
  const known = t.map((_, i) => i).filter((i) => !Number.isNaN(t[i]));
  if (known.length < 20) return null;
  const run = (list: number[], out: number[]): { back: number[]; clean: boolean } => {
    const back: number[] = [];
    let small = 0;
    for (let k = 1, day = 0; k < list.length; k++) {
      const step = t[list[k - 1]] - t[list[k]];
      if (step > HOUR) {
        day++;
        back.push(step);
      } else if (step > 60_000) small++;
      out[list[k]] = day;
    }
    return { back, clean: small <= list.length * 0.002 && back.length <= Math.min(62, list.length / 8) };
  };
  const at = rows.map(() => 0);
  const whole = run(known, at);
  const told = (back: number[]) => back.some((s) => s < DAY / 2);
  if (whole.clean && whole.back.length) {
    const daysOf = new Map<string, Set<number>>();
    for (const i of known) daysOf.set(pickers?.[i] ?? "", (daysOf.get(pickers?.[i] ?? "") ?? new Set()).add(at[i]));
    if ([...daysOf.values()].filter((d) => d.size > 1).length >= daysOf.size / 2) return { at, count: whole.back.length + 1, told: told(whole.back) };
  }
  if (!pickers) return null;
  const lists = new Map<string, number[]>();
  for (const i of known) lists.set(pickers[i], [...(lists.get(pickers[i]) ?? []), i]);
  if (lists.size > 500 || lists.size < 2) return null;
  const each = [...lists.values()].map((list) => run(list, at));
  if (!each.every((e) => e.clean) || each.filter((e) => e.back.length).length < each.length / 2) return null;
  return { at, count: Math.max(...each.map((e) => e.back.length)) + 1, told: each.some((e) => told(e.back)) };
}

/**
 * Takes out rows that are in the file twice: a day pasted a second time, or a
 * sheet with everything beside a sheet for each day. A few twins are two scans
 * of one line, and twins right below each other are pieces scanned one by one,
 * so those stay.
 */
function dropCopies(picks: Pick[], when: (p: Pick) => string): number {
  const twice = new Set<string>();
  const last = new Map<string, number>();
  let copies = 0;
  let apart = 0;
  const again = picks.map((p, i) => {
    const key = [when(p), p.picker, p.order, p.tour, p.loc, p.sku, p.qty].join("\u0001");
    const before = last.get(key);
    last.set(key, i);
    if (before === undefined) return false;
    twice.add(key);
    copies++;
    if (i - before > 1) apart++;
    return true;
  });
  if (picks.length < 10 || copies * 2 <= picks.length / 3) return 0;
  // Sorted after pasting, the twins stand together, but then nearly every row has one.
  if (apart < copies * 0.5 && twice.size < last.size * 0.95) return 0;
  let n = 0;
  picks.forEach((p, i) => {
    if (!again[i]) picks[n++] = p;
  });
  picks.length = n;
  return copies;
}

/**
 * Takes out the few rows on days that don't belong: one wrong date would add
 * a working day, or make a shift last ten years. Such a day stands apart from
 * the main run of dates and holds next to nothing beside a usual day. A short
 * Saturday holds far more, and the tail of a night shift is on the next day.
 */
function dropStray(picks: Pick[], stray: { count: number; example: string }, say: (p: Pick) => string): void {
  if (picks.length < 20) return;
  const count = new Map<number, number>();
  for (const p of picks) count.set(Math.floor(p.t / DAY), (count.get(Math.floor(p.t / DAY)) ?? 0) + 1);
  const days = [...count.keys()].sort((a, b) => a - b);
  const runs: number[][] = [];
  for (const d of days) {
    const run = runs[runs.length - 1];
    if (run && d - run[run.length - 1] <= 1) run.push(d);
    else runs.push([d]);
  }
  if (runs.length < 2) return;
  // The usual day is the one the middle pick falls on when days are put in order of size.
  let half = picks.length / 2;
  const usual = [...count.values()].sort((a, b) => a - b).find((n) => (half -= n) <= 0)!;
  const out = new Set<number>();
  const tiny = (d: number, share: number) => count.get(d)! <= Math.max(usual >= 20 ? 1 : 0, Math.floor(usual * share));
  const whole = runs.filter((run) => !run.every((d) => tiny(d, 0.05)));
  for (const run of runs) {
    if (whole.includes(run) || !whole.length) continue;
    const away = Math.min(...whole.flat().map((d) => Math.min(...run.map((x) => Math.abs(x - d)))));
    if (run.every((d) => tiny(d, away > 30 ? 0.05 : 0.02))) for (const d of run) out.add(d);
  }
  const isOut = (p: Pick) => out.has(Math.floor(p.t / DAY));
  const lost = picks.filter(isOut);
  if (!lost.length || lost.length > picks.length * 0.05) return;
  stray.count = lost.length;
  stray.example = say(lost[0]);
  let n = 0;
  for (const p of picks) if (!isOut(p)) picks[n++] = p;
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
