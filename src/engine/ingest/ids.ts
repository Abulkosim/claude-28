import type { ColumnMapping, Table } from "../types";
import { keeper } from "./rows";

export type IdRole = "order" | "picker" | "tour";

export interface IdColumn {
  values: string[];
  /** Blank cells that took the value above them. */
  filled: number;
}

/** What systems write where there is nothing. */
const NONE = /^(?:-+|–|—|n\/?a|#n\/a|null|\(null\)|none|nil|нет|yo'?q|无|\.|\?)$/iu;

/**
 * Orders, pickers and trips as written on every row. Two habits of exports
 * are undone here:
 *   - a value written only on the first line of its group goes to every line;
 *   - an order number with a line number behind it ("SO-48211/3") loses that.
 */
export function idColumn(table: Table, mapping: ColumnMapping, role: IdRole): IdColumn | null {
  const col = mapping[role];
  if (col === null) return null;
  const values = table.rows.map((r) => {
    const v = (r[col] ?? "").trim();
    return NONE.test(v) || (role !== "picker" && /^0+$/.test(v)) ? "" : v;
  });
  // A row without a location is no pick, but it may be the line that names the order.
  const place = mapping.locParts ?? (mapping.loc === null ? [] : [mapping.loc]);
  const kept = keeper(mapping);
  const used = table.rows.map((r, i) => kept(r) && (values[i] !== "" || place.some((c) => (r[c] ?? "").trim() !== "")));
  const people = role === "picker" || mapping.picker === null ? null : table.rows.map((r) => (r[mapping.picker!] ?? "").trim());
  const starts = (groupedStarts(values, used) && !(people && fillsOthers(values, used, people))) || (role !== "order" && followsOrder(table, mapping, values, used));
  const filled = starts ? fillDown(values, used) : 0;
  return { values: role === "order" ? withoutLines(values) : values, filled };
}

/**
 * True when a column is filled only where a group starts. Then a value is
 * never repeated on the very next row: the next row is blank instead. In a
 * column with real gaps, neighbours repeat all the time.
 */
function groupedStarts(values: string[], used: boolean[]): boolean {
  let written = 0;
  let blank = 0;
  let neighbours = 0;
  let same = 0;
  let before: string | null = null;
  for (let i = 0; i < values.length; i++) {
    if (!used[i]) continue;
    const v = values[i];
    if (before === null && v === "") return false;
    if (v === "") blank++;
    else {
      written++;
      if (before) {
        neighbours++;
        if (before === v) same++;
      }
    }
    before = v;
  }
  return blank >= Math.max(3, (written + blank) * 0.15) && same <= neighbours * 0.05 && blank > same * 10;
}

/**
 * True when the order is written once for each group and this column is blank
 * on the same rows. One person can have two orders running, so the names alone
 * would not show it.
 */
function followsOrder(table: Table, mapping: ColumnMapping, values: string[], used: boolean[]): boolean {
  if (mapping.order === null) return false;
  const orders = table.rows.map((r) => (r[mapping.order!] ?? "").trim());
  if (!groupedStarts(orders, used)) return false;
  let blank = 0;
  let same = 0;
  for (let i = 0; i < values.length; i++) {
    if (!used[i] || orders[i] !== "") continue;
    blank++;
    if (values[i] === "") same++;
  }
  return same >= blank * 0.98 && values[used.indexOf(true)] !== "";
}

/** True when the value above a blank cell is often another person's. Then the cell is only missing. */
function fillsOthers(values: string[], used: boolean[], people: string[]): boolean {
  let last = -1;
  let blank = 0;
  let others = 0;
  for (let i = 0; i < values.length; i++) {
    if (values[i] !== "") last = i;
    else if (used[i] && last >= 0 && people[i]) {
      blank++;
      if (people[last] && people[last] !== people[i]) others++;
    }
  }
  return others > blank * 0.1;
}

function fillDown(values: string[], used: boolean[]): number {
  let filled = 0;
  let last = "";
  for (let i = 0; i < values.length; i++) {
    if (values[i] !== "") last = values[i];
    else if (used[i]) {
      values[i] = last;
      filled++;
    }
  }
  return filled;
}

const LINE = /^(.*[\p{L}\p{N}])\s?[-/_.#:]\s?(\d{1,3})$/u;

/** Drops a line number from the end of order numbers, when that is clearly what it is. */
function withoutLines(values: string[]): string[] {
  const all = new Set<string>();
  const base = new Map<string, number>();
  let n = 0;
  let cut = 0;
  for (const v of values) {
    if (!v) continue;
    n++;
    all.add(v);
    const m = LINE.exec(v);
    if (!m) continue;
    cut++;
    base.set(m[1], (base.get(m[1]) ?? 0) + 1);
  }
  // Order numbers that already group rows are left alone.
  if (n < 10 || all.size < n * 0.6 || cut < n * 0.97) return values;
  const sizes = [...base.values()].sort((a, b) => a - b);
  if (base.size < 3 || base.size > all.size * 0.7 || sizes[sizes.length - 1] > 200 || sizes[sizes.length >> 1] > 60) return values;
  return values.map((v) => LINE.exec(v)?.[1] ?? v);
}
