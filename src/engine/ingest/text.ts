import { ReadError } from "./errors";
import { matchedRoles } from "./words";

const decode = (enc: string, bytes: Uint8Array, fatal = false) => new TextDecoder(enc, { fatal }).decode(bytes);

/** Bytes to text. Throws ReadError("binary") when the bytes are not text at all. */
export function decodeText(bytes: Uint8Array): { text: string; encoding: string } {
  const [a, b, c] = bytes;
  if (a === 0xef && b === 0xbb && c === 0xbf) return { text: decode("utf-8", bytes), encoding: "utf-8" };
  if (a === 0xff && b === 0xfe) return { text: decode("utf-16le", bytes), encoding: "utf-16le" };
  if (a === 0xfe && b === 0xff) return { text: decode("utf-16be", bytes), encoding: "utf-16be" };

  // Systems that write fixed blocks pad the end with zeros.
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end--;

  const head = bytes.subarray(0, Math.min(end, 65536));
  let control = 0;
  let nulEven = 0;
  let nulOdd = 0;
  for (let i = 0; i < head.length; i++) {
    const x = head[i];
    if (x === 0) i % 2 ? nulOdd++ : nulEven++;
    else if (x < 32 && (x < 9 || x > 13)) control++;
  }
  // UTF-16 without a BOM: digits, spaces and Latin letters have a zero on one side, and only there.
  const half = head.length / 2;
  for (const [enc, zeros, others] of [["utf-16le", nulOdd, nulEven], ["utf-16be", nulEven, nulOdd]] as const) {
    if (zeros < half * 0.2 || others > zeros * 0.01) continue;
    const text = decode(enc, bytes.subarray(0, end + (end % 2)));
    if (looksLikeText(text)) return { text, encoding: enc };
  }
  if (control > head.length * 0.005 || nulEven + nulOdd > head.length * 0.02) throw new ReadError("binary");

  let body = bytes.subarray(0, end);
  if (body.includes(0)) body = body.filter((x) => x !== 0);
  try {
    return { text: decode("utf-8", body, true), encoding: "utf-8" };
  } catch {
    // A cut or damaged character here and there is still UTF-8.
    const text = decode("utf-8", body);
    let bad = 0;
    let good = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c === 0xfffd) bad++;
      else if (c > 127) good++;
    }
    if (good >= bad * 10) return { text, encoding: "utf-8" };
    const encoding = guessLegacy(body);
    return { text: decode(encoding, body), encoding };
  }
}

function looksLikeText(text: string): boolean {
  const n = Math.min(text.length, 20000);
  let odd = 0;
  for (let i = 0; i < n; i++) {
    const c = text.charCodeAt(i);
    if ((c < 32 && (c < 9 || c > 13)) || c === 0xfffd || (c >= 0xe000 && c < 0xf900)) odd++;
  }
  return odd <= n * 0.005;
}

/**
 * Western words are ASCII with a lone accented letter here and there. Cyrillic
 * and Chinese words are runs of high bytes, and most Chinese text can also be
 * read as Cyrillic letters. So those two are both tried, and the one that
 * looks more like words wins.
 */
function guessLegacy(bytes: Uint8Array): "windows-1251" | "windows-1252" | "gb18030" {
  let high = 0;
  let inRuns = 0;
  let loneCapitals = 0;
  for (let i = 0; i < bytes.length; ) {
    if (bytes[i] < 0x80) {
      i++;
      continue;
    }
    const from = i;
    while (i < bytes.length && bytes[i] >= 0x80) i++;
    const run = i - from;
    high += run;
    if (run > 1) inRuns += run;
    // A capital on its own, as in "А-12-3", names an aisle in Russian. No French code has the word "À" in it.
    else if (bytes[from] >= 0xc0 && bytes[from] <= 0xdf && !isLetter(bytes[from - 1]) && !isLetter(bytes[i])) loneCapitals++;
  }
  if (inRuns + loneCapitals < high * 0.5) return "windows-1252";
  if (inRuns < high * 0.7) return "windows-1251";
  let chinese: string;
  try {
    chinese = decode("gb18030", bytes, true);
  } catch {
    return "windows-1251";
  }
  const russian = decode("windows-1251", bytes);
  return likeChinese(chinese) + headerWords(chinese) > likeRussian(russian) + headerWords(russian) ? "gb18030" : "windows-1251";
}

const isLetter = (b: number | undefined) => b !== undefined && ((b >= 65 && b <= 90) || (b >= 97 && b <= 122));

/** Column names we know in the best of the first rows, up to 1. Three settle it. */
function headerWords(text: string): number {
  const rows = text.slice(0, 20_000).split(/\r\n|\r|\n/).slice(0, 30);
  return Math.min(1, Math.max(...rows.map((r) => matchedRoles(r.split(/[,;\t|]/).map((c) => c.replace(/^\s*"|"\s*$/g, ""))))) / 3);
}

/** Share of the characters that are among the 3,755 everyday ones, which GB2312 keeps in one block. */
function likeChinese(text: string): number {
  let n = 0;
  let common = 0;
  for (const c of text.slice(0, 50_000)) {
    if (c.charCodeAt(0) < 128) continue;
    n++;
    if (EVERYDAY.has(c)) common++;
  }
  return n ? common / n : 0;
}

/** Share of the characters that are Cyrillic letters, less the capitals that turn up inside a word. */
function likeRussian(text: string): number {
  let n = 0;
  let good = 0;
  let before = "";
  for (const c of text.slice(0, 50_000)) {
    if (c.charCodeAt(0) > 127) {
      n++;
      if (/[А-Яа-яЁё№]/.test(c)) good += /[а-яё]/.test(before) && /[А-ЯЁ]/.test(c) ? -1 : 1;
    }
    before = c;
  }
  return n ? good / n : 0;
}

const EVERYDAY = new Set<string>();
for (let a = 0xb0; a <= 0xd7; a++) for (let b = 0xa1; b <= 0xfe; b++) EVERYDAY.add(decode("gb18030", Uint8Array.of(a, b)));
