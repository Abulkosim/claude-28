import { ReadError } from "./errors";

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
 * Cyrillic words are runs of high bytes. Western words are ASCII with a lone
 * accented letter here and there. Chinese (GB18030) characters come in byte
 * pairs, so every run has an even length and uses the whole high range.
 */
function guessLegacy(bytes: Uint8Array): "windows-1251" | "windows-1252" | "gb18030" {
  let high = 0;
  let letters = 0; // 0xC0..0xFF: all of Russian in cp1251
  let inRuns = 0;
  let oddRuns = 0;
  let loneCapitals = 0;
  for (let i = 0; i < bytes.length; ) {
    if (bytes[i] < 0x80) {
      i++;
      continue;
    }
    const from = i;
    while (i < bytes.length && bytes[i] >= 0x80) {
      if (bytes[i] >= 0xc0) letters++;
      i++;
    }
    const run = i - from;
    high += run;
    if (run > 1) inRuns += run;
    // A capital on its own, as in "А-12-3", names an aisle in Russian. No French code has the word "À" in it.
    else if (bytes[from] >= 0xc0 && bytes[from] <= 0xdf && !isLetter(bytes[from - 1]) && !isLetter(bytes[i])) loneCapitals++;
    if (run % 2) oddRuns++;
  }
  if (oddRuns === 0 && letters < high * 0.85) {
    try {
      decode("gb18030", bytes, true);
      return "gb18030";
    } catch {
      // not Chinese
    }
  }
  return inRuns + loneCapitals >= high * 0.5 ? "windows-1251" : "windows-1252";
}

const isLetter = (b: number | undefined) => b !== undefined && ((b >= 65 && b <= 90) || (b >= 97 && b <= 122));
