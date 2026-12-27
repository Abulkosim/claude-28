import { unzipSync } from "fflate";
import { ReadError } from "./errors";
import { matchedRoles } from "./words";

/** The parts of a workbook we need: one sheet as text cells, blanks kept so row numbers match Excel. */
export function readXlsx(bytes: Uint8Array): { records: string[][]; sheet: string } {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => /^\/?(\[Content_Types\]\.xml|xl\/(workbook|sharedStrings|styles)\.xml|xl\/_rels\/workbook\.xml\.rels|xl\/worksheets\/[^/]+\.xml)$/i.test(f.name),
    });
  } catch (e) {
    throw new ReadError("zip", e instanceof Error ? e.message : undefined);
  }
  const byName = new Map(Object.keys(files).map((k) => [k.replace(/^\//, "").toLowerCase(), k]));
  const text = (name: string): string => {
    const k = byName.get(name.toLowerCase());
    return k === undefined ? "" : new TextDecoder().decode(files[k]);
  };

  const workbook = text("xl/workbook.xml");
  if (!workbook) throw new ReadError("zip", "no workbook inside");

  const rels = new Map<string, string>();
  for (const m of text("xl/_rels/workbook.xml.rels").matchAll(/<(?:\w+:)?Relationship\b([^>]*)>/g)) {
    const target = attr(m[1], "Target");
    rels.set(attr(m[1], "Id"), target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`);
  }
  const sheets: { name: string; path: string }[] = [];
  let n = 0;
  for (const m of workbook.matchAll(/<(?:\w+:)?sheet\b([^>]*)>/g)) {
    n++;
    const path = rels.get(/\b\w+:id\s*=\s*["']([^"']*)/.exec(m[1])?.[1] ?? "") ?? `xl/worksheets/sheet${n}.xml`;
    if (byName.has(path.toLowerCase())) sheets.push({ name: unescape(attr(m[1], "name")), path });
  }
  if (!sheets.length) throw new ReadError("zip", "no worksheet inside");

  const shared = readShared(text("xl/sharedStrings.xml"));
  const styles = readStyles(text("xl/styles.xml"));
  const date1904 = /<(?:\w+:)?workbookPr\b[^>]*\bdate1904\s*=\s*["'](?:1|true)["']/.test(workbook);

  // The pick log is the sheet whose header we recognise; between equals, the longest one.
  let best: { records: string[][]; sheet: string } | null = null;
  let bestScore = -1;
  for (const s of sheets) {
    const records = readSheet(text(s.path), shared, styles, date1904);
    let words = 0;
    for (const r of records.slice(0, 40)) words = Math.max(words, matchedRoles(r));
    const score = (words >= 3 ? 1e9 : 0) + records.length;
    if (score > bestScore) {
      bestScore = score;
      best = { records, sheet: s.name };
    }
  }
  return best!;
}

function attr(tag: string, name: string): string {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return m ? (m[1] ?? m[2]) : "";
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function unescape(s: string): string {
  if (s.includes("<![CDATA[")) {
    return s
      .split(/(<!\[CDATA\[[\s\S]*?\]\]>)/)
      .map((p) => (p.startsWith("<![CDATA[") ? p.slice(9, -3) : unescape(p)))
      .join("");
  }
  if (s.includes("&")) {
    s = s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
      if (name) return ENTITY[name] ?? all;
      const cp = hex ? parseInt(hex, 16) : Number(dec);
      return cp <= 0x10ffff ? String.fromCodePoint(cp) : all;
    });
  }
  if (s.includes("_x")) s = s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  return s;
}

/** All <t> text inside a string item, without phonetic hints. */
function richText(xml: string): string {
  if (xml.includes("rPh")) xml = xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, "");
  let out = "";
  for (const m of xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)) out += unescape(m[1]);
  return out;
}

function readShared(xml: string): string[] {
  const out: string[] = [];
  for (const m of xml.matchAll(/<(?:\w+:)?si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)) out.push(richText(m[1] ?? ""));
  return out;
}

interface Style {
  date: boolean;
  time: boolean;
  /** Format "0000": pad with zeros to this many digits. */
  pad: number;
}
const PLAIN: Style = { date: false, time: false, pad: 0 };

function readStyles(xml: string): Style[] {
  const codes = new Map<number, string>();
  for (const m of xml.matchAll(/<(?:\w+:)?numFmt\b([^>]*)>/g)) codes.set(Number(attr(m[1], "numFmtId")), unescape(attr(m[1], "formatCode")));
  const xfs = /<(?:\w+:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:\w+:)?cellXfs>/.exec(xml)?.[1] ?? "";
  return [...xfs.matchAll(/<(?:\w+:)?xf\b([^>]*)>/g)].map((m) => styleOf(Number(attr(m[1], "numFmtId")), codes));
}

function styleOf(id: number, codes: Map<number, string>): Style {
  const code = codes.get(id);
  if (code !== undefined) {
    if (/^0+$/.test(code)) return { ...PLAIN, pad: code.length };
    const bare = code
      .split(";")[0]
      .replace(/"[^"]*"/g, "")
      .replace(/[\\_*]./g, "")
      .replace(/\[(?!(?:h+|m+|s+)\])[^\]]*\]/gi, "");
    if (/^general$/i.test(bare.trim())) return PLAIN;
    return { date: /[yd]|m{3}/i.test(bare), time: /[hs]/i.test(bare), pad: 0 };
  }
  if ((id >= 14 && id <= 17) || (id >= 27 && id <= 31) || id === 36 || (id >= 50 && id <= 58)) return { ...PLAIN, date: true };
  if (id === 22) return { ...PLAIN, date: true, time: true };
  if ((id >= 18 && id <= 21) || (id >= 32 && id <= 35) || (id >= 45 && id <= 47)) return { ...PLAIN, time: true };
  return PLAIN;
}

const two = (n: number) => (n < 10 ? `0${n}` : String(n));
function serialText(x: number, date1904: boolean): string {
  let sec = Math.round(x * 86400);
  if (sec >= 0 && sec < 86400) return `${two(Math.floor(sec / 3600))}:${two(Math.floor(sec / 60) % 60)}:${two(sec % 60)}`;
  if (date1904) sec += 1462 * 86400;
  const d = new Date((sec - 25569 * 86400) * 1000);
  if (Number.isNaN(d.getTime())) return String(x);
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`;
}

const NONE: string[] = [];

function readSheet(xml: string, shared: string[], styles: Style[], date1904: boolean): string[][] {
  const p = /<(\w+:)?worksheet\b/.exec(xml)?.[1] ?? "";
  const closeCell = `</${p}c>`;
  const openV = `<${p}v`;
  const closeV = `</${p}v>`;
  const tag = new RegExp(`<${p}(row|c)(?=[\\s/>])([^>]*)>`, "g");
  const records: string[][] = [];
  let row: string[] = NONE;
  let rowIndex = -1;
  let col = -1;
  let started = false;

  const flush = () => {
    if (!started || !row.length) return;
    // Rows that the file leaves out are blank rows on the sheet. The sheet limit bounds the padding.
    while (records.length < rowIndex && records.length < 1_048_576) records.push(NONE);
    records.push(row);
  };

  for (let m = tag.exec(xml); m; m = tag.exec(xml)) {
    const attrs = m[2];
    if (m[1] === "row") {
      flush();
      const r = Number(/(?:^|\s)r\s*=\s*["'](\d+)/.exec(attrs)?.[1] ?? 0);
      rowIndex = r > 0 ? Math.max(r - 1, records.length) : Math.max(rowIndex + 1, records.length);
      row = [];
      col = -1;
      started = true;
      continue;
    }
    const ref = /(?:^|\s)r\s*=\s*["']([A-Z]+)/i.exec(attrs)?.[1];
    if (ref) {
      col = 0;
      for (let i = 0; i < ref.length; i++) col = col * 26 + (ref.charCodeAt(i) & 31);
      col--;
    } else col++;
    if (attrs.endsWith("/")) continue;
    const end = xml.indexOf(closeCell, tag.lastIndex);
    if (end < 0) break;
    const body = xml.slice(tag.lastIndex, end);
    tag.lastIndex = end + closeCell.length;

    const type = /(?:^|\s)t\s*=\s*["'](\w+)/.exec(attrs)?.[1] ?? "n";
    let value = "";
    if (type === "inlineStr") value = richText(body);
    else {
      const v0 = body.indexOf(openV);
      const v1 = body.indexOf(closeV, v0);
      if (v0 < 0 || v1 < 0) continue;
      const raw = body.slice(body.indexOf(">", v0) + 1, v1);
      if (type === "s") value = shared[Number(raw)] ?? "";
      else if (type === "b") value = raw.trim() === "1" ? "TRUE" : "FALSE";
      else if (type === "e") value = "";
      else if (type === "str") value = unescape(raw);
      else if (type === "d") value = raw.replace("T", " ").replace(/(?:\.\d+)?Z?$/, "");
      else {
        const style = styles[Number(/(?:^|\s)s\s*=\s*["'](\d+)/.exec(attrs)?.[1] ?? 0)] ?? PLAIN;
        const x = Number(raw);
        if (raw.trim() === "" || Number.isNaN(x)) value = raw.trim();
        else if ((style.date || style.time) && x >= 0) value = serialText(x, date1904);
        else value = /^-?\d+$/.test(raw) ? raw : String(x);
        if (style.pad) value = value.padStart(style.pad, "0");
      }
    }
    if (value === "" || col > 16383) continue;
    while (row.length < col) row.push("");
    row[col] = value;
  }
  flush();
  return records;
}
