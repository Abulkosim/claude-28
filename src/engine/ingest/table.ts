import type { Table } from "../types";
import { guessDelimiter, parseCsv } from "./csv";
import { ReadError } from "./errors";
import { decodeText } from "./text";
import { TimeReader } from "./time";
import { matchedRoles } from "./words";
import { readXlsx } from "./xlsx";

/**
 * Bytes of a file to a table of text. Rows keep their place: the row at index
 * i is row `meta.headerRow + 2 + i` of the file, so blank rows in the middle
 * stay (as empty rows). A row can be shorter than the header; blank rows at
 * the end and a totals row are dropped. `meta.totalRows` counts the rows that
 * have something in them.
 */
export function readTable(bytes: Uint8Array, fileName: string): Table {
  if (bytes.length === 0) throw new ReadError("empty");
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts(0x50, 0x4b, 0x03, 0x04) || starts(0x50, 0x4b, 0x05, 0x06)) {
    const { records, sheet } = readXlsx(bytes);
    return toTable(records, { format: "xlsx", sheet });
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
  if (hint) records[0] = [];
  return toTable(records, { format: delimiter === "\t" ? "tsv" : "csv", delimiter, encoding });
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
  let headers = records[headerRow].map((h) => h.replace(/^\ufeff/, "").replace(/\s+/g, " ").trim());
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
  return { headers, rows, meta: { ...meta, headerRow, totalRows } };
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
  for (const { i, n } of rows.slice(0, 60)) {
    if (n < usual * 0.5) continue;
    const words = matchedRoles(records[i]);
    if (words > bestWords && words >= Math.min(2, usual)) {
      best = i;
      bestWords = words;
    }
  }
  if (best < 0) {
    // Otherwise the first row about as wide as the rest, unless it is already data.
    const k = rows.findIndex((r) => r.n >= Math.ceil(usual * 0.6));
    const below = rows.slice(k + 1, k + 4).map((r) => records[r.i]);
    if (looksLikeData(records[rows[k].i], below)) throw new ReadError("no-header");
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
