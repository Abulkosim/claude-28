import { matchedRoles } from "./words";

const QUOTE = 34;
const LF = 10;
const CR = 13;
const SPACE = 32;

/** True when a quoted value contains three or more lines with as many delimiters as a full row. */
function swallowsRows(value: string, d: number, width: number): boolean {
  if (width < 3 || value.length < width * 3) return false;
  let full = 0;
  let marks = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c === d) marks++;
    else if (c === LF || (c === CR && value.charCodeAt(i + 1) !== LF)) {
      if (marks >= width - 1 && ++full >= 3) return true;
      marks = 0;
    }
  }
  return false;
}

/**
 * Delimited text to records. Quotes follow RFC 4180. A quote counts only when
 * it opens a field and its partner ends one (a delimiter, a line end or the
 * end of the file comes next). Any other quote is a character, as in
 * `"3/4 valve` and `Pipe 12" long`, so it can't swallow the rows after it.
 */
export function parseCsv(text: string, delimiter: string): string[][] {
  const d = delimiter.charCodeAt(0);
  const n = text.length;
  const out: string[][] = [];
  let row: string[] = [];
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  let literalAt = -1;
  let retries = 0;
  let widest = 0;
  if (i >= n) return out;

  for (;;) {
    // At the start of a field.
    let value = "";
    let j = i;
    if (text.charCodeAt(i) === QUOTE && i !== literalAt && retries < 2000) {
      let from = i + 1;
      let closed = false;
      for (;;) {
        const q = text.indexOf('"', from);
        if (q < 0) break;
        if (text.charCodeAt(q + 1) === QUOTE) {
          value += text.slice(from, q + 1);
          from = q + 2;
          continue;
        }
        let after = q + 1;
        while (text.charCodeAt(after) === SPACE) after++;
        const c = text.charCodeAt(after);
        if (after < n && c !== d && c !== LF && c !== CR) break;
        value += text.slice(from, q);
        j = after;
        closed = true;
        break;
      }
      // A "field" that holds several whole rows is two stray quotes that found each other.
      if (closed && swallowsRows(value, d, widest)) closed = false;
      if (!closed) {
        literalAt = i;
        retries++;
        continue;
      }
    }
    const rest = j;
    while (j < n) {
      const c = text.charCodeAt(j);
      if (c === d || c === LF || c === CR) break;
      j++;
    }
    if (j > rest) value = value ? value + text.slice(rest, j) : text.slice(rest, j);
    row.push(value);

    if (j >= n) {
      out.push(row);
      return out;
    }
    if (text.charCodeAt(j) === d) {
      i = j + 1;
      if (i >= n) {
        row.push("");
        out.push(row);
        return out;
      }
      continue;
    }
    out.push(row);
    if (row.length > widest) widest = row.length;
    row = [];
    i = text.charCodeAt(j) === CR && text.charCodeAt(j + 1) === LF ? j + 2 : j + 1;
    if (i >= n) return out;
  }
}

/** Which delimiter splits the start of the file into the most regular table. */
export function guessDelimiter(text: string): string {
  const cut = text.length > 65536;
  const head = cut ? text.slice(0, 65536) : text;
  let best = ",";
  let bestScore = 0;
  for (const d of [",", ";", "\t", "|"]) {
    let records = parseCsv(head, d);
    if (cut) records = records.slice(0, -1);
    records = records.filter((r) => r.some((c) => c.trim() !== "")).slice(0, 300);
    if (!records.length) continue;
    const widths = new Map<number, number>();
    for (const r of records) widths.set(r.length, (widths.get(r.length) ?? 0) + 1);
    let width = 1;
    let count = 0;
    for (const [w, c] of widths) {
      if (w > 1 && (c > count || (c === count && w > width))) {
        width = w;
        count = c;
      }
    }
    if (width < 2) continue;
    let words = 0;
    for (const r of records.slice(0, 40)) words = Math.max(words, matchedRoles(r));
    const regular = (count / records.length) * (1 - 1 / (width + 1));
    const score = regular * (records[0].length > 1 ? 1 : 0.5) + 0.15 * Math.min(4, words);
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}
