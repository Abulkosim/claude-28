import { DEFAULT_FLOOR, type FloorBuild, type FloorParams, type LocationPattern, type Pick, type Stop } from "../types";
import { ordinal, splitLocation, stepOf } from "./location";

const RUNS = /\d+|\D+/g;

/** "2" before "10", "Z" before "AA", numbers before letters. */
export function naturalCompare(a: string, b: string): number {
  const x = a.match(RUNS) ?? [];
  const y = b.match(RUNS) ?? [];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const dx = /^\d/.test(x[i]);
    const dy = /^\d/.test(y[i]);
    if (dx !== dy) return dx ? -1 : 1;
    if (dx) {
      const d = Number(x[i]) - Number(y[i]);
      if (d) return d;
    } else if (x[i] !== y[i]) {
      // Longer letter runs come later, as in A..Z, AA. A shared start ("A-", "A") is not a longer run.
      const lx = x[i].replace(/\P{L}/gu, "").length;
      const ly = y[i].replace(/\P{L}/gu, "").length;
      if (lx !== ly) return lx - ly;
      return x[i] < y[i] ? -1 : 1;
    }
  }
  return x.length - y.length;
}

const CYRILLIC = "АВЕКМНОРСТУХ";
const LATIN = "ABEKMHOPCTYX";
const toLatin = (s: string) => s.replace(/[АВЕКМНОРСТУХ]/g, (c) => LATIN[CYRILLIC.indexOf(c)]);
const FOREIGN = /[\u0400-\u04ff]/;

interface Place {
  code: string;
  count: number;
  /** The aisle, in one spelling. */
  key: string;
  bay: number;
  /** The rest of the code, in one spelling. With `key` it names one shelf. */
  rest: string;
  /** Where the bay is along its aisle, from 0. Set by `number`. */
  pos: number;
}

/** Habits of naming aisles that the drawing took into account. */
export interface FloorNotes {
  /** Only every second, or fifth, or tenth aisle name is in use: the step, and the first names. */
  step: { by: number; names: string[] } | null;
  /** "01L" and "01R" are the two sides of aisle 01: how many aisles have sides, and an example. */
  sides: { aisles: number; names: string[] } | null;
}

const positive = (x: number, fallback: number) => (Number.isFinite(x) && x > 0 ? x : fallback);

/** Location codes to a floor plan. */
export function buildFloor(picks: Pick[], pattern: LocationPattern, params: FloorParams): FloorBuild {
  return planFloor(picks, pattern, params).floor;
}

/**
 * The floor, and one spelling for each shelf: "a-7-3" and "A-07-3" are the
 * same place, so `spelling` gives both the one that is used most.
 */
export function planFloor(picks: Pick[], pattern: LocationPattern, params: FloorParams): { floor: FloorBuild; spelling: Map<string, string>; notes: FloorNotes } {
  const counts = new Map<string, number>();
  for (const p of picks) counts.set(p.loc, (counts.get(p.loc) ?? 0) + 1);

  const unknown: { code: string; count: number }[] = [];
  let places: Place[] = [];
  const leaveOut = (out: (p: Place) => boolean) => {
    for (const p of places) if (out(p)) unknown.push({ code: p.code, count: p.count });
    places = places.filter((p) => !out(p));
  };
  const bayAt = pattern.roles.indexOf("bay");
  const labels = new Map<string, string>();
  // Excel drops leading zeros, so "03" and "3" are the same.
  const plain = (t: string) => t.toUpperCase().replace(/^0+(?=\d)/, "");
  for (const [code, count] of counts) {
    const tokens = bayAt < 0 ? null : splitLocation(code, pattern);
    const bay = tokens ? ordinal(tokens[bayAt]) : NaN;
    if (!tokens || Number.isNaN(bay)) {
      unknown.push({ code, count });
      continue;
    }
    const parts = tokens.filter((_, i) => pattern.roles[i] === "aisle" || pattern.roles[i] === "zone");
    const rest = tokens.filter((_, i) => pattern.roles[i] !== "aisle" && pattern.roles[i] !== "zone");
    const key = parts.map(plain).join("-");
    const label = parts.map((t) => t.toUpperCase()).join("-");
    if (label.length > (labels.get(key)?.length ?? -1)) labels.set(key, label);
    places.push({ code, count, key, bay, rest: rest.map(plain).join("-"), pos: 0 });
  }

  // А-12 typed on a Russian keyboard and A-12 on an English one are one aisle,
  // but only when the file mixes both. A fully Cyrillic floor keeps its own order.
  const keys = [...labels.keys()];
  const cyrillic = keys.filter((k) => FOREIGN.test(k));
  if (cyrillic.length && keys.some((k) => /[A-Z]/.test(k)) && cyrillic.every((k) => !FOREIGN.test(toLatin(k)))) {
    for (const p of places) p.key = toLatin(p.key);
    for (const k of cyrillic) {
      if (!labels.has(toLatin(k))) labels.set(toLatin(k), toLatin(labels.get(k)!));
      labels.delete(k);
    }
  }

  // BULK-07-1 and STAGE-01-1 have the shape of a rack code, but no rack stands there.
  const word = (key: string) => /\p{L}{3,}$/u.test(key);
  const words = [...labels.keys()].filter(word);
  if (words.length && words.length <= labels.size * 0.34 && labels.size - words.length >= 3) leaveOut((p) => word(p.key));

  const sides = joinSides(places, labels, counts);
  const spot = aisleSpots(new Set(places.map((p) => p.key)), params.pairedRacks, labels, picks.length);
  numberBays(places, spot.order, params.oddEvenFacing);
  const limit = strayLimit(places);
  if (limit < Infinity) leaveOut((p) => p.pos > limit);
  unknown.sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : 1));

  let bays = 1;
  for (const p of places) bays = Math.max(bays, p.pos + 1);

  const bayLength = positive(params.bayLength, DEFAULT_FLOOR.bayLength);
  const cross = Number.isFinite(params.crossAisleWidth) && params.crossAisleWidth >= 0 ? params.crossAisleWidth : DEFAULT_FLOOR.crossAisleWidth;
  const every = params.crossEvery !== null && params.crossEvery >= 1 ? Math.floor(params.crossEvery) : Infinity;
  const middles = every === Infinity ? 0 : Math.floor((bays - 1) / every);
  const crossAisles = [0];
  for (let k = 1; k <= middles; k++) crossAisles.push(k * every * bayLength + k * cross);
  crossAisles.push(bays * bayLength + (middles + 1) * cross);

  const stops: Record<string, Stop> = {};
  const used = new Map<string, Place>();
  for (const p of places) {
    stops[p.code] = {
      aisle: spot.at.get(p.key)!,
      y: cross / 2 + (p.pos + 0.5) * bayLength + (every === Infinity ? 0 : Math.floor(p.pos / every)) * cross,
    };
    const shelf = `${p.key}|${p.rest}`;
    const seen = used.get(shelf);
    if (!seen || p.count > seen.count) used.set(shelf, p);
  }
  const spelling = new Map<string, string>();
  for (const p of places) spelling.set(p.code, used.get(`${p.key}|${p.rest}`)!.code);

  const aisleNames = spot.names.length ? spot.names : [""];
  const aisles = aisleNames.length;
  const { depot } = params;
  const named = depot === "left" ? 0 : depot === "right" ? aisles - 1 : depot === "middle" ? Math.floor((aisles - 1) / 2) : Math.round(depot);
  const floor: FloorBuild = {
    layout: {
      aisles,
      aislePitch: positive(params.aislePitch, DEFAULT_FLOOR.aislePitch),
      crossAisles,
      depotAisle: Math.min(aisles - 1, Math.max(0, Number.isFinite(named) ? named : 0)),
      aisleWidth: params.aisleWidth,
      crossAisleWidth: cross,
    },
    stops,
    aisleNames,
    bays,
    unknown,
  };
  return { floor, spelling, notes: { step: spot.step, sides } };
}

/**
 * 01L and 01R, or 01A and 01B, are the left and the right of one walking aisle.
 * That takes nearly every aisle to have a number and one of the two letters,
 * and most numbers to come with both. The letter goes to the rest of the code.
 */
function joinSides(places: Place[], labels: Map<string, string>, counts: Map<string, number>): FloorNotes["sides"] {
  const cut = new Map<string, { base: string; side: string }>();
  for (const key of new Set(places.map((p) => p.key))) {
    const m = /^(.*\d)-?([LRAB])$/.exec(key);
    if (!m) return null;
    cut.set(key, { base: m[1], side: m[2] });
  }
  const sides = new Set([...cut.values()].map((c) => c.side));
  const both = new Map<string, number>();
  for (const { base } of cut.values()) both.set(base, (both.get(base) ?? 0) + 1);
  if (sides.size !== 2 || !(sides.has("L") ? sides.has("R") : sides.has("A") && sides.has("B"))) return null;
  if (both.size < 3 || [...both.values()].filter((n) => n === 2).length < both.size * 0.7 || counts.size < 10) return null;
  const names = [...cut.keys()].sort(naturalCompare).slice(0, 2).map((k) => labels.get(k)!);
  for (const [key, { base }] of cut) {
    const label = labels.get(key)!.replace(/-?[LRAB]$/, "");
    if (label.length > (labels.get(base)?.length ?? -1)) labels.set(base, label);
  }
  for (const p of places) {
    const { base, side } = cut.get(p.key)!;
    p.key = base;
    p.rest = `${side}-${p.rest}`;
  }
  return { aisles: both.size, names };
}

interface Name {
  key: string;
  /** What comes before the counting part: a zone, a building, or the letter in "B07". */
  group: string;
  /** The counting part as a number: 7 for "07", 3 for "C". NaN when it doesn't count. */
  n: number;
  letter: boolean;
}

function nameOf(key: string): Name {
  const m = /^(.*?)(\d+)$/.exec(key);
  if (m) return { key, group: m[1], n: Number(m[2]), letter: false };
  const at = key.lastIndexOf("-") + 1;
  return { key, group: key.slice(0, at), n: ordinal(key.slice(at)), letter: true };
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** I, O and Q look like 1 and 0. In Russian: Й, О, Щ and the letters that have no sound. */
const NOT_USED = [9, 15, 17];
const NOT_USED_RU = [10, 15, 26, 27, 28, 29];

/** More missing aisles in a row than this is a jump in the numbering and not a gap on the floor. */
const MOST_MISSING = 5;

/**
 * Which walking aisle each aisle name belongs to. An aisle that nobody picked
 * from still stands there, so 01, 02, 05 leaves room for 03 and 04. With
 * paired racks, 1 faces 2 and 3 faces 4 by name.
 */
function aisleSpots(present: Set<string>, paired: boolean, labels: Map<string, string>, picks: number) {
  const order = [...present].sort(naturalCompare);
  const at = new Map<string, number>();
  const names: string[] = [];
  const groups = new Map<string, Name[]>();
  const stepped = new Map<Name[], { by: number; from: number }>();
  for (const key of order) {
    const name = nameOf(key);
    const id = `${name.group}|${Number.isNaN(name.n) ? "?" : name.letter ? "a" : "1"}`;
    groups.set(id, [...(groups.get(id) ?? []), name]);
  }
  // 1-A, 2-B, 1-C, 2-D: the number in front takes turns, and the letters run on through both.
  const all = [...groups.values()].flat().sort((a, b) => a.n - b.n);
  if (groups.size > 1 && all.length >= 6 && all.every((x, i) => x.letter === all[0].letter && (i === 0 || x.n === all[i - 1].n + 1)) && [...groups.values()].every((l) => l.length > 1 && l.every((x, i) => i === 0 || x.n > l[i - 1].n + 1))) {
    groups.clear();
    groups.set("", all);
  }
  // 01, 03, 05 with nothing between, in a log that would have shown it, is how the aisles are
  // named. With paired racks the names between are the racks across, so there they stay.
  let step: FloorNotes["step"] = null;
  if (!paired) {
    for (const list of groups.values()) {
      if (list.length < 4 || Number.isNaN(list[0].n) || picks < list.length * 10) continue;
      const by = list.slice(1).reduce((d, x) => gcd(d, x.n - list[0].n), 0);
      const span = (list[list.length - 1].n - list[0].n) / by + 1;
      if (by < 2 || list.length < span * 0.6) continue;
      step ??= { by, names: list.slice(0, 3).map((x) => labels.get(x.key)!) };
      const from = list[0].n;
      for (const x of list) x.n = from + (x.n - from) / by;
      stepped.set(list, { by, from });
    }
  }
  for (const list of groups.values()) {
    const jump = stepped.get(list);
    const counted = !Number.isNaN(list[0].n);
    const has = new Set(list.map((x) => x.n));
    // Only call it a skip when nothing else is missing.
    let skipped: number[] = [];
    if (counted && list[0].letter && !jump) {
      const missing: number[] = [];
      for (let n = list[0].n; n <= list[list.length - 1].n; n++) if (!has.has(n)) missing.push(n);
      const usual = FOREIGN.test(list[0].key) ? NOT_USED_RU : NOT_USED;
      if (missing.every((n) => usual.includes(n))) skipped = missing;
    }
    // Slots along the numbering, with long jumps closed up. The first slot keeps its side of the pair.
    const slots: { slot: number; n: number; key: string | null }[] = [];
    let slot = counted && paired ? (list[0].n + (list[0].n > 0 ? 1 : 0)) % 2 : 0;
    let before: number | null = null;
    for (const x of list) {
      if (counted && before !== null) {
        const gap: number[] = [];
        for (let n = before + 1; n < x.n && gap.length <= MOST_MISSING; n++) if (!skipped.includes(n)) gap.push(n);
        if (gap.length <= MOST_MISSING) for (const n of gap) slots.push({ slot: slot++, n, key: null });
        else if (paired && (slot + x.n + (skipped.length ? 0 : 1)) % 2 !== 0) slot++;
      }
      slots.push({ slot: slot++, n: x.n, key: x.key });
      before = x.n;
    }
    const base = names.length;
    const missingName = (at: number) => {
      const n = jump ? jump.from + (at - jump.from) * jump.by : at;
      const near = labels.get(list[0].key)!;
      if (list[0].letter) return near.slice(0, near.lastIndexOf("-") + 1) + (n <= 26 ? String.fromCharCode((FOREIGN.test(near) ? 0x410 : 65) + n - 1) : `A${String.fromCharCode(65 + n - 27)}`);
      return near.replace(/\d+$/, (d) => String(n).padStart(d.length, "0"));
    };
    for (const s of slots) {
      const a = base + (paired ? s.slot >> 1 : s.slot);
      if (s.key !== null) at.set(s.key, a);
      const label = s.key !== null ? labels.get(s.key)! : missingName(s.n);
      names[a] = names[a] === undefined ? label : `${names[a]}/${label}`;
    }
  }
  // An aisle where the log has neither rack still needs a name on the drawing.
  for (let a = 0; a < names.length; a++) names[a] ??= "";
  return { at, names, order, step };
}

/** Sets `pos` on every place: where its bay stands along the aisle, from 0. */
function numberBays(places: Place[], order: string[], oddEven: boolean): void {
  if (!places.length) return;
  const numbers = new Set(places.map((p) => p.bay));
  // 010, 020, 030 are neighbours. Odd numbers alone are one side of an aisle, which oddEven already halves.
  let step = stepOf(numbers);
  if (step === 2 && oddEven) step = 1;
  let min = Infinity;
  for (const n of numbers) min = Math.min(min, n);
  // 1 faces 2 and 3 faces 4, also when bay 1 never shows up in the log.
  if (oddEven && step === 1 && min > 0 && min % 2 === 0) min--;

  const start = runOnStarts(places, order, step);
  for (const p of places) {
    const from = start?.get(p.key) ?? min;
    p.pos = Math.max(0, Math.round((p.bay - from) / step));
    if (oddEven) p.pos >>= 1;
  }
}

/**
 * Some buildings number their bays on through the aisles: A 1..30, B 31..60,
 * or 101.. in aisle 1 and 201.. in aisle 2. Returns the first bay of each
 * aisle then, or null when aisles share their numbers as usual.
 */
function runOnStarts(places: Place[], order: string[], step: number): Map<string, number> | null {
  if (order.length < 3) return null;
  const range = new Map<string, { min: number; max: number; bays: Set<number> }>();
  for (const p of places) {
    const r = range.get(p.key) ?? { min: Infinity, max: -Infinity, bays: new Set<number>() };
    r.min = Math.min(r.min, p.bay);
    r.max = Math.max(r.max, p.bay);
    r.bays.add(p.bay);
    range.set(p.key, r);
  }
  const list = order.map((key) => ({ key, ...range.get(key)! }));
  if (list.reduce((n, r) => n + r.bays.size, 0) < list.length * 3) return null;
  for (let i = 1; i < list.length; i++) if (list[i].min <= list[i - 1].max) return null;

  // Look for the regular count per aisle: the one that leaves the shortest aisles.
  const names = list.map((r) => nameOf(r.key));
  const counted = names.every((x) => !Number.isNaN(x.n) && x.group === names[0].group);
  let best: { depth: number; start: number[] } | null = null;
  const span = list[list.length - 1].max - list[0].min;
  for (const at of counted ? [list.map((_, i) => i), names.map((x) => x.n - names[0].n)] : [list.map((_, i) => i)]) {
    for (let w = step; w <= Math.min(span, 5000); w += step) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < list.length; i++) {
        lo = Math.min(lo, list[i].min - at[i] * w);
        hi = Math.max(hi, list[i].max - at[i] * w);
      }
      const depth = hi - lo + 1;
      // Round numbers win a tie: aisle 3 starts at 301, not at 298.
      if (depth <= w + step && (!best || depth < best.depth || (depth === best.depth && w % 10 === 0))) best = { depth, start: at.map((k) => lo + k * w) };
    }
  }
  return new Map(list.map((r, i) => [r.key, best ? best.start[i] : r.min]));
}

/**
 * Systems park goods in made-up places such as A-999-1. One of those would
 * stretch the floor to a kilometre. Bays far beyond a wide gap, holding
 * almost none of the picks, are not real bays. Returns the last real position.
 */
function strayLimit(places: Place[]): number {
  const byBay = new Map<number, number>();
  let total = 0;
  for (const p of places) {
    byBay.set(p.pos, (byBay.get(p.pos) ?? 0) + p.count);
    total += p.count;
  }
  const bays = [...byBay.keys()].sort((a, b) => a - b);
  let above = 0;
  let limit = Infinity;
  for (let i = bays.length - 1; i > 0; i--) {
    above += byBay.get(bays[i])!;
    if (above > total * 0.02) break;
    const range = bays[i - 1] - bays[0] + 1;
    if (bays[i] - bays[i - 1] > Math.max(50, 2 * range)) limit = bays[i - 1];
  }
  return limit;
}
