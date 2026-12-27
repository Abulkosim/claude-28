import { ReadError } from "./errors";

const decode = (enc: string, bytes: Uint8Array, fatal = false) => new TextDecoder(enc, { fatal }).decode(bytes);

/** Bytes to text. Throws ReadError("binary") when the bytes are not text at all. */
export function decodeText(bytes: Uint8Array): { text: string; encoding: string } {
  const [a, b, c] = bytes;
  if (a === 0xef && b === 0xbb && c === 0xbf) return { text: decode("utf-8", bytes), encoding: "utf-8" };
  if (a === 0xff && b === 0xfe) return { text: decode("utf-16le", bytes), encoding: "utf-16le" };
  if (a === 0xfe && b === 0xff) return { text: decode("utf-16be", bytes), encoding: "utf-16be" };

  const head = bytes.subarray(0, 65536);
  let control = 0;
  let nulEven = 0;
  let nulOdd = 0;
  for (let i = 0; i < head.length; i++) {
    const x = head[i];
    if (x === 0) i % 2 ? nulOdd++ : nulEven++;
    else if (x < 32 && (x < 9 || x > 13)) control++;
  }
  if (nulEven + nulOdd > 0) {
    // UTF-16 without a BOM: nearly every second byte is zero, always on the same side.
    const half = head.length / 2;
    if (control === 0 && nulOdd > half * 0.4 && nulEven === 0) return { text: decode("utf-16le", bytes), encoding: "utf-16le" };
    if (control === 0 && nulEven > half * 0.4 && nulOdd === 0) return { text: decode("utf-16be", bytes), encoding: "utf-16be" };
    throw new ReadError("binary");
  }
  if (control > head.length * 0.005) throw new ReadError("binary");

  try {
    return { text: decode("utf-8", bytes, true), encoding: "utf-8" };
  } catch {
    const encoding = guessLegacy(bytes);
    return { text: decode(encoding, bytes), encoding };
  }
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
  return inRuns >= high * 0.5 ? "windows-1251" : "windows-1252";
}
