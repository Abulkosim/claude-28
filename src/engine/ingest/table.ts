import type { SheetInfo, Table } from "../types";
import { guessColumns } from "./columns";
import { guessDelimiter, parseCsv } from "./csv";
import { ReadError } from "./errors";
import { decodeText } from "./text";
import { TimeReader } from "./time";
import { matchedRoles, normHeader } from "./words";
import { readXlsx, type Sheet } from "./xlsx";

/**
 * Bytes of a file to a table of text. Rows keep their place: the row at index
 * i is row `meta.headerRow + 2 + i` of the file, so blank rows in the middle
 * stay (as empty rows). A row can be shorter than the header; blank rows at
 * the end and a totals row are dropped. `meta.totalRows` counts the rows that
 * have something in them.
 *
 * A workbook gives the sheet that looks most like a pick log. Sheets with the
 * same columns (one per day) are read as one table, in the order of the
 * workbook; rows after the first sheet then have running numbers.
 * `options.sheet` reads that sheet alone, or those sheets when it is a list. Sheets in a list whose
 * columns differ from the first one of them are left out.
 */
export function readTable(bytes: Uint8Array, fileName: string, options: { sheet?: string | string[] } = {}): Table {
  if (bytes.length === 0) throw new ReadError("empty");
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts(0x50, 0x4b, 0x03, 0x04) || starts(0x50, 0x4b, 0x05, 0x06)) {
    return fromSheets(readXlsx(bytes), options.sheet);
  }
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) {
    // A password-protected .xlsx uses the same container as the old .xls.
    const latin = new TextDecoder("latin1").decode(bytes).replace(/\0/g, "");
    throw new ReadError("old-excel", latin.includes("EncryptedPackage") ? "password" : undefined);
  }
  if (new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-")) throw new ReadError("pdf");

  const { text, encoding } = decodeText(bytes);
  if (!text.replace(/^\ufeff/, "").trim()) throw new ReadError("empty");
  // Many systems save a web page or XML under an .xls name.
  if (/^\ufeff?\s*<(?:!doctype|html|table|head|meta|\?xml|style)/i.test(text)) throw new ReadError("old-excel", "html");

  const hint = /^\ufeff?sep=([^\r\n])\r?\n/i.exec(text);
  const delimiter = hint ? hint[1] : guessDelimiter(text);
  const records = parseCsv(text, delimiter);
  // ="0012" is how some systems stop Excel from eating the zeros.
  for (const r of records) for (let c = 0; c < r.length; c++) if (r[c].charCodeAt(0) === 61) r[c] = r[c].replace(/^="(.*)"$/s, "$1");
  if (hint) records[0] = [];
  return toTable(records, { format: delimiter === "\t" ? "tsv" : "csv", delimiter, encoding });
}

/** "Putaway", "Summary", "Сводная": sheets that say themselves that they are not picks. */
const NOT_PICKS =
  /(?:^| )(?:put ?aways?|receiving|receipts?|inbound|replen\p{L}*|returns?|cancelled|summary|totals?|pivot|overview|report|counts?|stock|inventory|размещени\p{L}*|при[её]мка|поступлени\p{L}*|пополнени\p{L}*|возврат\p{L}*|сводная|сводка|свод|итоги?|остатки|инвентаризаци\p{L}*|joylash\p{L}*|qabul|qaytarish|jami|xulosa|жами|einlagerung|wareneingang|nachschub|retouren|zusammenfassung|ubersicht|resumen|recepcion|ubicado|devoluciones|resume|reception|rangement|retours|ozet|kabul|iade|podsumowanie|przyjecia|zwroty|riepilogo|resumo)(?: |$)|上架|收货|补货|退货|汇总|总结|盘点|入库|入荷|集計/u;

function fromSheets(sheets: Sheet[], wanted?: string | string[]): Table {
  const read = sheets.map((s) => {
    try {
      const table = toTable(s.records, { format: "xlsx", sheet: s.name });
      const { mapping, confidence } = guessColumns(table);
      const placed = (mapping.loc !== null || !!mapping.locParts) && confidence.loc! >= 0.5;
      const timed = mapping.time !== null || mapping.date !== null;
      return { ...s, table, error: null, grade: placed ? (timed ? 2 : 1) : 0 };
    } catch (error) {
      if (!(error instanceof ReadError)) throw error;
      return { ...s, table: null, error, grade: -1 };
    }
  });
  type Read = (typeof read)[number];
  const size = (s: Read) => s.table?.meta.totalRows ?? 0;
  const names = typeof wanted === "string" ? [wanted] : (wanted ?? []);
  const key = (s: Read) => s.table!.headers.map(normHeader).sort().join("|");
  let chosen = read.filter((s) => names.includes(s.name)).slice(0, names.length);
  const lead = chosen.reduce((a: Read | undefined, b) => (!a?.table || (b.table && b.grade > a.grade) ? b : a), undefined);
  if (chosen.length > 1) chosen = chosen.filter((s) => s === lead || (s.table && lead?.table && key(s) === key(lead)));
  if (!chosen.length) {
    // A hidden sheet is read only when no visible one has a location in it.
    const shown = read.filter((s) => !s.hidden);
    const all = shown.some((s) => s.grade > 0) || !read.some((s) => s.grade > 0) ? shown : read;
    // A sheet called "Putaway" is read only when there is no other log.
    const named = all.filter((s) => !NOT_PICKS.test(normHeader(s.name)));
    const pool = Math.max(...all.map((s) => s.grade)) === Math.max(-1, ...named.map((s) => s.grade)) ? named : all;
    const top = Math.max(...pool.map((s) => s.grade));
    const best = pool.filter((s) => s.grade === top).reduce((a, b) => (size(b) > size(a) ? b : a));
    chosen = [best];
    if (top === 2) {
      const seen = new Set<string>();
      chosen = pool.filter((s) => {
        if (s.grade !== 2 || key(s) !== key(best)) return false;
        // The same sheet copied under another name is one shift, not two.
        const start = JSON.stringify(s.table!.rows.slice(0, 50));
        if (seen.has(start)) return false;
        seen.add(start);
        return true;
      });
    }
  }
  const [first] = chosen;
  if (!first.table) throw first.error!;
  const { headers, meta } = first.table;
  let { rows } = first.table;
  let totalRows = meta.totalRows;
  const order = headers.map(normHeader);
  for (const { table } of chosen.slice(1)) {
    const theirs = table!.headers.map(normHeader);
    const from = order.map((h, i) => (theirs[i] === h ? i : theirs.indexOf(h)));
    rows = rows.concat(table!.rows.map((r) => (r.length ? from.map((c) => r[c] ?? "") : r)));
    totalRows += table!.meta.totalRows;
  }
  const info: SheetInfo[] = read.map((s) => ({ name: s.name, read: chosen.includes(s), hidden: s.hidden, rows: size(s), log: s.grade === 2 }));
  return { headers, rows, meta: { ...meta, totalRows, sheets: info } };
}

const blank = (r: string[]) => {
  for (const c of r) if (c.trim() !== "") return false;
  return true;
};
const filled = (r: string[]) => {
  let n = 0;
  for (const c of r) if (c.trim() !== "") n++;
  return n;
};

const TOTAL =
  /^(?:grand\s+|sub)?(?:totals?|sum|итоги?|итого|всего|сумма|jami|жами|umumiy|合计|总计|小计|总数|suma|summe|gesamt|gesamtsumme|toplam|genel toplam|somme)(?!\p{L})/iu;

function toTable(records: string[][], meta: Pick<Table["meta"], "format" | "delimiter" | "encoding" | "sheet">): Table {
  const headerRow = findHeader(records);
  // No names at all. The columns get made-up ones, and the values must speak for themselves.
  const plain = headerRow < 0;
  let headers = (plain ? records.reduce((a, b) => (b.length > a.length ? b : a)).map((_, c) => `Column ${c + 1}`) : records[headerRow]).map((h) => h.replace(/^\ufeff/, "").replace(/\s+/g, " ").trim());
  let end = records.length;
  while (end > headerRow + 1 && blank(records[end - 1])) end--;

  // Totals and footers: label or lone cells under full rows.
  const usual = commonest(records.slice(headerRow + 1, Math.min(end, headerRow + 301)).map(filled).filter((n) => n > 0));
  for (let k = 0; k < 5 && end > headerRow + 2; k++) {
    const r = records[end - 1];
    const n = filled(r);
    const isTotal = n < usual && r.some((c) => TOTAL.test(c.trim()));
    if (!blank(r) && !isTotal && !(n === 1 && usual >= 3)) break;
    end--;
  }

  const rows = records.slice(headerRow + 1, end);
  while (headers.length > 1 && headers[headers.length - 1] === "") headers.pop();
  let width = headers.length;
  let totalRows = 0;
  for (const r of rows) {
    if (!blank(r)) totalRows++;
    for (let c = r.length - 1; c >= width; c--) {
      if (r[c].trim() !== "") {
        width = c + 1;
        break;
      }
    }
  }
  if (totalRows === 0) throw new ReadError("no-rows");
  if (width > headers.length) headers = [...headers, ...Array<string>(width - headers.length).fill("")];
  // Excel leaves empty cells at the end of a row out of the file. That is not a broken row.
  if (meta.format === "xlsx") for (const r of rows) if (r.length) while (r.length < width) r.push("");
  const table: Table = { headers, rows, meta: { ...meta, headerRow, totalRows } };
  if (plain) {
    const { mapping, confidence } = guessColumns(table);
    const sure = (x: number | undefined) => (x ?? 0) >= 0.5;
    const read = totalRows >= 10 && mapping.loc !== null && sure(confidence.loc) && (sure(confidence.time) || sure(confidence.date));
    if (!read) throw new ReadError("no-header");
  }
  return table;
}

/** Most frequent number; the larger one on a tie. */
function commonest(xs: number[]): number {
  const count = new Map<number, number>();
  let best = 0;
  for (const x of xs) count.set(x, (count.get(x) ?? 0) + 1);
  for (const [x, c] of count) {
    const b = count.get(best) ?? 0;
    if (c > b || (c === b && x > best)) best = x;
  }
  return best;
}

/** Index of the row with the column names, or -1 when the file starts with data. */
function findHeader(records: string[][]): number {
  const rows: { i: number; n: number }[] = [];
  for (let i = 0; i < records.length && rows.length < 300; i++) {
    const n = filled(records[i]);
    if (n > 0) rows.push({ i, n });
  }
  if (!rows.length) throw new ReadError("empty");
  const usual = commonest(rows.map((r) => r.n));

  // Names we know settle it.
  let best = -1;
  let bestWords = 0;
  // A row below the first full-width one needs a third name to take its place: two short cells of
  // data can spell column names by chance ("Ts", "raf"), three hardly ever do.
  // That holds when the first row is as wide as the data and is not data itself; a narrower row on top
  // is a title, and the real header under it may have only two names we know.
  const first = rows.findIndex((r) => r.n >= Math.ceil(usual * 0.6));
  const firstIsHeader =
    first >= 0 && rows[first].n === usual && !looksLikeData(records[rows[first].i], rows.slice(first + 1, first + 4).map((r) => records[r.i]));
  for (const [k, { i, n }] of rows.slice(0, 60).entries()) {
    if (n < usual * 0.5) continue;
    const words = matchedRoles(records[i]);
    const need = firstIsHeader && k > first ? Math.min(3, usual) : Math.min(2, usual);
    if (words > bestWords && words >= need) {
      best = i;
      bestWords = words;
    }
  }
  if (best < 0) {
    // Otherwise the first row about as wide as the rest, unless it is already data.
    const k = rows.findIndex((r) => r.n >= Math.ceil(usual * 0.6));
    const below = rows.slice(k + 1, k + 4).map((r) => records[r.i]);
    if (looksLikeData(records[rows[k].i], below)) return -1;
    best = rows[k].i;
  }
  if (rows[rows.length - 1].i === best) throw new ReadError("no-rows");
  return best;
}

const shape = (s: string) => s.trim().replace(/\p{L}/gu, "A").replace(/\d/g, "9");

function looksLikeData(row: string[], below: string[][]): boolean {
  const cells = row.map((c) => c.trim()).filter(Boolean);
  if (cells.every((c, i) => c === String(i + 1)) && cells.length > 1) return false; // columns numbered 1, 2, 3
  if (cells.every((c) => /^[\d\s.,+-]+$/.test(c))) return true;
  const t = new TimeReader([]);
  for (let c = 0; c < row.length; c++) {
    const s = row[c].trim();
    if (!/\d/.test(s)) continue;
    if (!/^\d+$/.test(s) && t.read(s)) return true;
    if (below.length && /[^\p{L}\d]|^\d{3,}$|^\p{L}\d+$/u.test(s) && below.every((r) => shape(r[c] ?? "") === shape(s))) return true;
  }
  return false;
}
