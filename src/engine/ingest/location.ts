import type { LocationPattern, TokenRole } from "../types";

type Mode = LocationPattern["split"]["mode"];
/** D: digits only. L: letters only. M: both. */
type Class = "D" | "L" | "M";

const RUNS = /\p{N}+|[\p{L}\p{M}]+/gu;
const WORDS = /[\p{L}\p{M}\p{N}]+/gu;

function cut(code: string, mode: Mode, widths?: number[]): string[] | null {
  if (mode === "sep") return code.match(WORDS);
  if (mode === "class") return code.match(RUNS);
  let bare = (code.match(WORDS) ?? []).join("");
  // Saved as a number, 010203 lost its zero.
  const full = (widths ?? []).reduce((a, b) => a + b, 0);
  if (bare.length === full - 1 && widths![0] > 1 && /^[1-9]\d+$/.test(bare)) bare = `0${bare}`;
  let at = 0;
  const out: string[] = [];
  for (const w of widths ?? []) {
    out.push(bare.slice(at, at + w));
    at += w;
  }
  return bare && at === bare.length ? out : null;
}

const classOf = (t: string): Class => (/^\d+$/.test(t) ? "D" : /^[\p{L}\p{M}]+$/u.test(t) ? "L" : "M");

/**
 * The place of a bay in its row: 7 for "07", 1 for "A", 27 for "AA". Letters
 * count in their own alphabet. NaN when the token has no order.
 */
export function ordinal(token: string): number {
  if (/^\d{1,9}$/.test(token)) return Number(token);
  const t = token.toUpperCase();
  if (/^[A-Z]{1,2}$/.test(t)) return [...t].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
  if (/^[А-Я]$/.test(t)) return t.charCodeAt(0) - 0x410 + 1;
  return NaN;
}

/** Class of each token as the examples show it: null where the examples disagree. */
const classCache = new WeakMap<LocationPattern, (Class | null)[]>();
function exampleClasses(p: LocationPattern): (Class | null)[] {
  let known = classCache.get(p);
  if (!known) {
    known = p.roles.map((_, i) => {
      const seen = new Set(p.examples.filter((e) => e.tokens.length === p.roles.length).map((e) => classOf(e.tokens[i])));
      return seen.size === 1 ? [...seen][0] : null;
    });
    classCache.set(p, known);
  }
  return known;
}

/** Cuts a code by the pattern. null when it has other parts than the pattern expects. Tokens keep the case of the code. */
export function splitLocation(code: string, pattern: LocationPattern): string[] | null {
  const tokens = cut(code, pattern.split.mode, pattern.split.widths);
  if (!tokens || tokens.length !== pattern.roles.length) return null;
  const expected = exampleClasses(pattern);
  const strict = pattern.split.mode === "fixed";
  for (let i = 0; i < tokens.length; i++) {
    const role = pattern.roles[i];
    if (role === "bay" && Number.isNaN(ordinal(tokens[i]))) return null;
    // "DOCK1" has the length of "A1203" but not its shape.
    if ((role === "bay" || strict) && expected[i] && expected[i] !== classOf(tokens[i])) return null;
  }
  return tokens;
}

interface Column {
  distinct: number;
  cls: Class;
  max: number;
  /** How full the range of numbers is, 0..1, counting in the step they use (010, 020, 030). */
  spread: number;
  /** Share of the codes that have the most common value. */
  top: number;
}

/** The regular step of a set of numbers: 10 for 010, 020, 030. 1 when there is none, or too few to say. */
export function stepOf(numbers: Iterable<number>): number {
  const all = [...new Set(numbers)];
  if (all.length < 8) return 1;
  for (const step of [100, 50, 25, 20, 10, 5, 4, 3, 2]) {
    const rest = new Map<number, number>();
    for (const x of all) rest.set(x % step, (rest.get(x % step) ?? 0) + 1);
    // One stray number must not hide the step.
    if (Math.max(...rest.values()) >= Math.max(all.length * 0.97, Math.min(all.length, 8)) && (rest.size === 1 || all.length > 30)) return step;
  }
  return 1;
}

function columnsOf(cuts: string[][]): Column[] {
  if (!cuts.length) return [];
  return cuts[0].map((_, i) => {
    const count = new Map<string, number>();
    const cls = { D: 0, L: 0, M: 0 };
    let max = 0;
    let min = Infinity;
    for (const c of cuts) {
      const t = c[i].toUpperCase();
      count.set(t, (count.get(t) ?? 0) + 1);
    }
    for (const [t, k] of count) {
      const kind = classOf(t);
      cls[kind] += k;
      if (kind === "D") {
        max = Math.max(max, Number(t));
        min = Math.min(min, Number(t));
      }
    }
    const numbers = [...count.keys()].filter((t) => classOf(t) === "D").map(Number);
    const spread = numbers.length > 1 ? count.size / ((max - min) / stepOf(numbers) + 1) : 1;
    const main = (Object.keys(cls) as Class[]).reduce((a, b) => (cls[b] > cls[a] ? b : a));
    return { distinct: count.size, cls: cls[main] >= cuts.length * 0.95 ? main : "M", max, spread, top: Math.max(...count.values()) / cuts.length };
  });
}

/** Share of the locations in a file that fit, counting a code as often as it is written. Blank ones don't count. */
export function rowFit(locations: string[], pattern: LocationPattern): number {
  const known = new Map<string, boolean>();
  let n = 0;
  let good = 0;
  for (const code of locations) {
    if (!code) continue;
    let fits = known.get(code);
    if (fits === undefined) known.set(code, (fits = splitLocation(code, pattern) !== null));
    n++;
    if (fits) good++;
  }
  return n ? good / n : 0;
}

/** The cuts that have the most common number of tokens. */
function majority(cuts: (string[] | null)[]): string[][] {
  const count = new Map<string, number>();
  const key = (c: string[]) => c.map(classOf).join("");
  let best = "";
  for (const c of cuts) {
    if (!c) continue;
    const k = key(c);
    count.set(k, (count.get(k) ?? 0) + 1);
    if ((count.get(k) ?? 0) > (count.get(best) ?? 0)) best = k;
  }
  return cuts.filter((c): c is string[] => !!c && c.length === best.length);
}

const varies = (c: Column, n: number) => c.distinct > 1 && !(n >= 200 && c.top >= 0.99);

export function guessLocationPattern(codes: string[]): LocationPattern {
  const all = [...new Set(codes.map((c) => c.trim()))].filter((c) => c !== "");
  // A few thousand codes say as much as a million.
  const step = Math.max(1, Math.floor(all.length / 4000));
  const sample = step === 1 ? all : all.filter((_, i) => i % step === 0);

  const words = majority(sample.map((c) => cut(c, "sep")));
  const runs = majority(withLostZeros(sample).map((c) => cut(c, "class")));
  const wordCols = columnsOf(words);
  const runCols = columnsOf(runs);

  let split: LocationPattern["split"] = needsClassSplit(words, wordCols) ? { mode: "class" } : { mode: "sep" };
  let cuts = split.mode === "sep" ? words : runs;
  let cols = split.mode === "sep" ? wordCols : runCols;

  {
    const widths = fixedWidths(runs, runCols);
    if (widths) {
      const fixed = sample.map((c) => cut(c, "fixed", widths)).filter((c): c is string[] => !!c);
      if (fixed.length >= runs.length * 0.9) {
        split = { mode: "fixed", widths };
        cuts = majority(fixed);
        cols = columnsOf(cuts);
      }
    }
  }

  const pattern: LocationPattern = { split, roles: assignRoles(cols, cuts), fit: 0, examples: [] };
  // Examples come from the majority, spread over the file, and settle what kind of token a bay is.
  const main = cols.map((c) => c.cls);
  const good: { code: string; tokens: string[] }[] = [];
  for (const code of sample) {
    const tokens = cut(code, split.mode, split.widths);
    if (tokens && tokens.length === cols.length && tokens.every((t, i) => main[i] === "M" || classOf(t) === main[i])) good.push({ code, tokens });
  }
  const want = Math.min(5, good.length);
  for (let i = 0; i < want; i++) pattern.examples.push(good[Math.floor((i * good.length) / want)]);
  let fits = 0;
  for (const code of all) if (splitLocation(code, pattern)) fits++;
  pattern.fit = all.length ? fits / all.length : 0;
  pattern.rowFit = rowFit(codes, pattern);
  // One token can't be both an aisle and a bay.
  if (!pattern.roles.includes("aisle")) pattern.fit *= 0.3;
  return pattern;
}

/** True when a separator-only cut would leave the bay glued to a letter or to the aisle ("A12-3", "R07B12"). */
function needsClassSplit(cuts: string[][], cols: Column[]): boolean {
  const mixed = cols.map((c, i) => (c.cls === "M" && varies(c, cuts.length) ? i : -1)).filter((i) => i >= 0);
  if (!mixed.length) return false;
  const first = mixed[0];
  const pureAfter = Math.max(0, ...cols.slice(first + 1).filter((c) => c.cls === "D" && varies(c, cuts.length)).map((c) => c.distinct));
  if (cols.filter((c) => varies(c, cuts.length)).length < 3 || !pureAfter) return true;
  // "A1-12-3": is the 1 part of the aisle's name, or a bay?
  const digits = new Set(cuts.map((c) => c[first].replace(/\D/g, ""))).size;
  return digits > pureAfter;
}

/**
 * Codes such as "A1203" hide several numbers in one run of digits. Finds the
 * widths that make each piece a compact range that starts low. null when
 * nothing needs cutting.
 */
function fixedWidths(cuts: string[][], cols: Column[]): number[] | null {
  if (!cuts.length) return null;
  const n = cuts.length;
  const widths: number[] = [];
  let cutAny = false;
  const varying = cols.filter((c) => varies(c, n)).length;
  for (let i = 0; i < cols.length; i++) {
    const w = cuts[0][i].length;
    const same = cuts.filter((c) => c[i].length === w).length;
    if (same < n * 0.95) return null;
    if (cols[i].cls !== "D" || !varies(cols[i], n)) {
      widths.push(w);
      continue;
    }
    const alone = varying === 1 && !cols.slice(0, i).some((c) => c.cls === "L");
    const pieces = cutDigits(cuts.filter((c) => c[i].length === w).map((c) => c[i]), w, alone, varying);
    if (pieces.length > 1) cutAny = true;
    widths.push(...pieces);
  }
  return cutAny ? widths : null;
}

/** Codes that are all digits, some one digit short: those lost a leading zero in Excel. */
function withLostZeros(codes: string[]): string[] {
  let long = 0;
  for (const c of codes) long = Math.max(long, c.length);
  if (long < 4 || long > 10) return codes;
  let short = 0;
  for (const c of codes) {
    if (!/^[1-9]\d+$/.test(c) || c.length < long - 1) return codes;
    if (c.length === long - 1) short++;
  }
  return short ? codes.map((c) => c.padStart(long, "0")) : codes;
}

/** With few codes there is nothing to measure, so cut the way people do. */
const USUAL: Record<number, number[]> = { 4: [2, 2], 5: [2, 2, 1], 6: [2, 2, 2], 7: [2, 3, 2], 8: [2, 2, 2, 2] };

function cutDigits(values: string[], w: number, alone: boolean, varying: number): number[] {
  const n = values.length;
  const stat = (from: number, len: number) => {
    const seen = new Set<number>();
    let min = Infinity;
    let max = 0;
    let lastDigit = 0;
    for (const v of values) {
      const x = Number(v.slice(from, from + len));
      if (x % 10 > lastDigit) lastDigit = x % 10;
      seen.add(x);
      if (x < min) min = x;
      if (x > max) max = x;
    }
    // Numbers past 20 that never end in 7, 8 or 9 are not a sequence: the last digit is a level.
    // Numbers that go up in tens or fives are, though: 005, 010, 015.
    const step = stepOf(seen);
    const glued = step === 1 && len > 1 && max >= 20 && lastDigit <= 6;
    return { density: glued ? 0.05 : seen.size / ((max - min) / step + 1), distinct: seen.size, max, glued };
  };
  if (w < 2 || w > 10) return [w];
  const whole = stat(0, w);
  // "B312" as level 3, bay 12: many first digits, but the last two never pass 60.
  if (w === 3 && !alone && n >= 20 && whole.max >= 200 && stat(1, 2).max <= 60 && stat(1, 2).distinct > 6) return [1, 2];
  if (n < 40) {
    if (w === 3 && varying < 3 && whole.glued && n >= 12) return [2, 1];
    if (w <= 3) return alone ? [w - Math.ceil(w / 2), Math.ceil(w / 2)] : [w];
    // Digits after a letter are bay and level, with a wider bay when the length is odd.
    if (varying > 2 && w === 3) return [w];
    if (!alone && w === 5) return [3, 2];
    if (!alone && w === 6) return [3, 3];
    return USUAL[w] ?? [w];
  }
  // A dense run is a plain sequence, such as order numbers or long bay numbers.
  if (whole.density >= 0.5 && !alone) return [w];
  if (w === 2) return alone ? [1, 1] : [w];
  // Three digits after a letter: "bay, level" only when the last digit stays in a small range.
  if (w === 3 && !alone && (stat(2, 1).distinct > 6 || (varying > 2 && !whole.glued))) return [w];

  const memo = new Map<number, number>();
  const density = (from: number, len: number) => {
    const k = from * 4 + len;
    let d = memo.get(k);
    if (d === undefined) memo.set(k, (d = Math.min(1, 2 * stat(from, len).density)));
    return d;
  };
  let best: number[] = [w];
  let bestScore = w <= 3 ? Math.min(1, 2 * whole.density) - 0.15 : -Infinity;
  const walk = (from: number, parts: number[], sum: number) => {
    if (from === w) {
      if (alone && parts.length < 2) return;
      const score = sum / parts.length - 0.15 * parts.length;
      if (score > bestScore + 1e-9) {
        bestScore = score;
        best = parts;
      }
      return;
    }
    if (parts.length === 5) return;
    for (const len of [2, 3, 1]) if (from + len <= w) walk(from + len, [...parts, len], sum + density(from, len));
  };
  walk(0, [], 0);
  return best;
}

/**
 * True when a last number adds nothing: every place is already told apart
 * without it. That is a check digit, and it must not be taken for the bay.
 */
function isCheck(cuts: string[][], cols: Column[], i: number): boolean {
  if (cuts.length < 40 || cols[i].cls !== "D" || cols[i].distinct <= 10) return false;
  const rest = new Set(cuts.map((c) => c.filter((_, k) => k !== i).join("-")));
  return rest.size >= new Set(cuts.map((c) => c.join("-"))).size * 0.995;
}

function assignRoles(cols: Column[], cuts: string[][]): TokenRole[] {
  const n = cuts.length;
  const roles: TokenRole[] = cols.map(() => "ignore");
  const v = cols.map((c, i) => (varies(c, n) ? i : -1)).filter((i) => i >= 0);
  if (!cols.length) return roles;
  if (v.length >= 3 && isCheck(cuts, cols, v[v.length - 1])) v.pop();

  // How many bays a token could count. In a small file the biggest number says more than the number of values.
  const size = (i: number) => {
    const c = cols[i];
    if (c.cls === "M") return 0;
    // A few numbers thrown over a wide range are not the places along an aisle.
    const thin = c.cls === "D" && n >= 60 && c.spread < 0.15 ? 0.2 : 1;
    return thin * (c.distinct + (n < 60 && c.cls === "D" ? Math.min(60, c.max) / 2 : 0)) * (c.cls === "L" ? 0.5 : 1);
  };
  const pickBay = (among: number[]) => {
    const top = Math.max(...among.map(size));
    return among.find((i) => size(i) > 0 && size(i) >= top * 0.6) ?? among[0];
  };

  if (v.length < 2) {
    // One aisle, or one bay: use a constant token for the other half.
    const label = (i: number) => cols[i].cls === "L" && cols[i + 1]?.cls === "D";
    if (v.length === 0) {
      // A single place such as A-1-1: read it the usual way.
      if (cols.length === 3 && cols[0].cls === "L" && cols[1].cls === "D") return ["aisle", "bay", "level"];
      const nums = cols.map((_, i) => i).filter((i) => cols[i].cls === "D");
      const bay = nums.length > 1 ? nums[1] : (nums[0] ?? cols.length - 1);
      if (bay > 0) roles[bay - 1] = "aisle";
      roles[bay] = "bay";
      return roles;
    }
    const only = v[0];
    const after = cols.findIndex((c, i) => i > only && c.cls === "D");
    if (after > 0) {
      roles[only] = "aisle";
      roles[after] = "bay";
      return roles;
    }
    roles[only] = "bay";
    const before = [...Array(only).keys()].reverse();
    const aisle = before.find((i) => !label(i)) ?? before[0];
    if (aisle !== undefined) roles[aisle] = "aisle";
    return roles;
  }

  let [first, ...rest] = v;
  // "A-5-2" in a building with one aisle: a letter that never changes, then a longer and a shorter count.
  const label = first === 1 && cols[0].cls === "L" && [...new Set(cuts.map((c) => c[0].toUpperCase()))].some((t) => t.length <= 2);
  if (v.length === 2 && label && cols[first].cls === "D" && size(first) > size(rest[0]) && cols[rest[0]].distinct <= 10) {
    roles[0] = "aisle";
    roles[first] = "bay";
    roles[rest[0]] = "level";
    return roles;
  }
  if (rest.length >= 2 && cols[first].distinct <= 6) {
    const [second, third] = rest;
    const lettersThenDigits = cols[second].cls === "L" && cols[third].cls === "D";
    // A third number with more than 8 values is too much for a level, so it is the bay.
    if (lettersThenDigits || (cols[third].distinct > 8 && (pickBay(rest) !== second || (rest.length >= 3 && cols[first].cls === "D")))) {
      roles[first] = "zone";
      [first, ...rest] = rest;
    }
  }
  roles[first] = "aisle";
  const bay = pickBay(rest);
  roles[bay] = "bay";
  let level = false;
  for (const i of rest.filter((i) => i > bay)) {
    roles[i] = !level && cols[i].distinct <= 10 ? "level" : "slot";
    level ||= roles[i] === "level";
  }
  for (const i of rest.filter((i) => i < bay)) {
    roles[i] = !level && cols[i].distinct <= 10 ? "level" : "slot";
    level ||= roles[i] === "level";
  }
  return roles;
}
