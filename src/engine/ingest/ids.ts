import type { ColumnMapping, Table } from "../types";

export type IdRole = "order" | "picker" | "tour";

export interface IdColumn {
  values: string[];
  /** Blank cells that took the value above them. */
  filled: number;
}

/**
 * Orders, pickers and trips as written on every row. Two habits of exports
 * are undone here:
 *   - a value written only on the first line of its group goes to every line;
 *   - an order number with a line number behind it ("SO-48211/3") loses that.
 */
export function idColumn(table: Table, mapping: ColumnMapping, role: IdRole): IdColumn | null {
  const col = mapping[role];
  if (col === null) return null;
  const values = table.rows.map((r) => (r[col] ?? "").trim());
  // A row without a location is no pick, but it may be the line that names the order.
  const place = mapping.locParts ?? (mapping.loc === null ? [] : [mapping.loc]);
  const used = table.rows.map((r, i) => values[i] !== "" || place.some((c) => (r[c] ?? "").trim() !== ""));
  const filled = groupedStarts(values, used) ? fillDown(values, used) : 0;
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
