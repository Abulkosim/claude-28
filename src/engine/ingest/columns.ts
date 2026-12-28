import type { ColumnGuess, ColumnMapping, Role, Table } from "../types";
import { guessRows, isFlag, keeper } from "./rows";
import { guessLocationPattern, splitLocation } from "./location";
import { parseQuantities } from "./quantity";
import { clockReader, digitClock, TimeReader } from "./time";
import { isEarly, isOther, isPlace, isRowKind, locPart, matchHeader, normHeader, PART_ORDER, type LocPart } from "./words";

const ROLES: Role[] = ["time", "date", "picker", "order", "tour", "loc", "sku", "qty"];

/** How far the values alone can be trusted to name a role. */
const ALONE: Record<Role, number> = { time: 0.85, date: 0.75, loc: 0.8, picker: 0.65, order: 0.65, tour: 0, sku: 0.6, qty: 0.65 };
const ENOUGH = 0.45;
/** The most a column gets when only its values speak for it and its name is strange. */
const UNSURE = 0.55;

// "col1", "x", "": a name that says nothing.
const NAMELESS = /^(?:(?:col|column|field|f|c|unnamed|столбец|колонка|поле|ustun|列|字段|spalte|colonne|columna)?\s*\d*|\p{L})$/u;

/** Guesses the role of each column from its name and from its values. */
export function guessColumns(table: Table): ColumnGuess {
  const rows = table.rows.slice(0, 5000).filter((r) => r.some((c) => c.trim() !== ""));
  const scores: { role: Role; col: number; score: number }[] = [];
  /** The same without holding back for a name we don't know. */
  const guesses: { role: Role; col: number; score: number }[] = [];
  const looksLoc: number[] = [];
  for (let col = 0; col < table.headers.length; col++) {
    const names = matchHeader(table.headers[col]);
    const values = valueScores(rows.map((r) => (r[col] ?? "").trim()), Math.max(names.time ?? 0, names.date ?? 0) > 0.5);
    looksLoc[col] = values.loc * Math.max(names.loc ?? 0, 0.8);
    // A name that means something else ("status") must not be taken for a picker because it has few values.
    const nameless = NAMELESS.test(normHeader(table.headers[col]));
    const early = isEarly(table.headers[col]);
    const place = isPlace(table.headers[col]);
    const other = isOther(table.headers[col]) || isFlag(table.headers[col]) || isRowKind(table.headers[col]);
    for (const role of ROLES) {
      if (place && role !== "loc") continue;
      let named = names[role] ?? 0;
      if (role === "time") named = Math.max(named, (names.date ?? 0) * 0.97);
      if (role === "date") named = Math.max(named, (names.time ?? 0) * 0.9);
      const v = values[role];
      const free = v * ALONE[role];
      const about = role === "time" || role === "date" || role === "picker";
      const alone = free * (nameless ? 1 : role === "time" || role === "date" || role === "loc" ? 0.8 : 0.6) * (early && about ? 0.5 : 1);
      const score = Math.max(named * (0.35 + 0.65 * Math.min(1, v / 0.4)), alone);
      if (score > 0.15) scores.push({ role, col, score });
      if (free > 0.4 && !(other && !about) && !(other && role === "picker")) guesses.push({ role, col, score: early && about ? free / 2 : free });
    }
  }
  scores.sort((a, b) => b.score - a.score || a.col - b.col);

  const mapping: ColumnMapping = { time: null, date: null, picker: null, order: null, tour: null, loc: null, sku: null, qty: null };
  const confidence: ColumnGuess["confidence"] = {};
  const used = new Set<number>();
  // One column with whole codes wins. Otherwise the code may be spread over several.
  const parts = Math.max(0, ...looksLoc) >= 0.5 ? null : (namedParts(table.headers, rows) ?? bareParts(table.headers, rows));
  if (parts) {
    mapping.locParts = parts.cols;
    confidence.loc = parts.score;
    for (const c of parts.cols) used.add(c);
  }
  const take = (role: Role, col: number, score: number) => {
    mapping[role] = col;
    confidence[role] = Math.round(Math.min(1, score) * 100) / 100;
    used.add(col);
  };
  for (const { role, col, score } of scores) {
    if (score < ENOUGH || mapping[role] !== null || used.has(col) || (parts && role === "loc")) continue;
    take(role, col, score);
  }
  const values = (col: number) => rows.map((r) => (r[col] ?? "").trim());
  if (mapping.tour !== null && tripTrouble(table, mapping, mapping.tour)) {
    used.delete(mapping.tour);
    mapping.tour = null;
    delete confidence.tour;
  }
  // A column in a language or a code we don't know. Offered at a confidence that asks for a look.
  guesses.sort((a, b) => b.score - a.score || a.col - b.col);
  for (const { role, col, score } of guesses) {
    if (mapping[role] !== null || used.has(col) || role === "loc" || role === "tour") continue;
    if ((role === "time" || role === "date") && (mapping.time !== null || mapping.date !== null)) continue;
    if (role === "picker" && new Set(values(col)).size < 2) continue;
    take(role, col, Math.min(score, UNSURE));
  }
  // Nothing works without a location, so offer the best there is and let the low number say so.
  if (mapping.loc === null && !parts) {
    const s = scores.find((x) => x.role === "loc" && !used.has(x.col));
    if (s) take("loc", s.col, s.score);
  }
  // A date column is only needed when the time column has no date in it.
  if (mapping.time !== null && mapping.date !== null) {
    const t = clockReader(values(mapping.time), true);
    if (t.withDate > 0.5) {
      mapping.date = null;
      delete confidence.date;
    }
  }
  const filter = guessRows(table, mapping);
  if (filter) mapping.rows = filter;
  return { mapping, confidence };
}

interface Parts {
  cols: number[];
  score: number;
}

const ONE_TOKEN = /^\s*[\p{L}\p{N}]{1,6}\s*$/u;

/** Different values in a column, or null when they are not short single tokens. */
function tokensOf(rows: string[][], col: number): Set<string> | null {
  const seen = new Set<string>();
  let filled = 0;
  let good = 0;
  for (const r of rows) {
    const s = r[col] ?? "";
    if (s.trim() === "") continue;
    filled++;
    if (!ONE_TOKEN.test(s)) continue;
    good++;
    seen.add(s.trim().toUpperCase());
  }
  return good > 0 && good >= filled * 0.9 && seen.size <= 400 ? seen : null;
}

/** Columns called aisle, bay, level and the like, put in that order whatever their order in the file. */
function namedParts(headers: string[], rows: string[][]): Parts | null {
  const found: { col: number; part: LocPart }[] = [];
  headers.forEach((h, col) => {
    const part = locPart(h);
    if (part && !found.some((f) => f.part === part) && tokensOf(rows, col)) found.push({ col, part });
  });
  found.sort((a, b) => PART_ORDER.indexOf(a.part) - PART_ORDER.indexOf(b.part));
  // Something that names the aisle, then something to stand in front of.
  const core = found.filter((f) => f.part !== "zone" && f.part !== "level");
  if (core.length < 2 || !["aisle", "row", "rack"].includes(core[0].part)) return null;

  // A zone matters only when aisle 3 of zone 1 and aisle 3 of zone 2 are different places.
  if (found[0].part === "zone") {
    const zones = new Map<string, Set<string>>();
    for (const r of rows) {
      const key = `${r[core[0].col] ?? ""}|${r[core[1].col] ?? ""}`;
      zones.set(key, (zones.get(key) ?? new Set()).add(r[found[0].col] ?? ""));
    }
    const shared = [...zones.values()].filter((z) => z.size > 1).length;
    if (shared < Math.max(2, zones.size * 0.05) || zoneWanders(headers, rows, found.map((f) => f.col))) found.shift();
  }
  return { cols: found.map((f) => f.col), score: 0.95 };
}

/** True when the same item sits on the same shelf in several zones: then the zone is about something else. */
export function zoneWanders(headers: string[], rows: string[][], [zone, ...place]: number[]): boolean {
  const sku = headers.findIndex((h) => (matchHeader(h).sku ?? 0) > 0.7);
  if (sku < 0) return false;
  const seen = new Map<string, { n: number; zones: Set<string> }>();
  for (const r of rows) {
    const key = [...place, sku].map((c) => r[c] ?? "").join("|");
    const s = seen.get(key) ?? { n: 0, zones: new Set<string>() };
    s.n++;
    s.zones.add(r[zone] ?? "");
    seen.set(key, s);
  }
  const twice = [...seen.values()].filter((s) => s.n > 1);
  return twice.length >= 5 && twice.filter((s) => s.zones.size > 1).length > twice.length * 0.3;
}

/** Neighbouring columns without names whose values count like aisle, bay and level. */
function bareParts(headers: string[], rows: string[][]): Parts | null {
  if (rows.length < 20) return null;
  const sets = headers.map((h, c) => (NAMELESS.test(normHeader(h)) ? tokensOf(rows, c) : null));
  const digits = (s: Set<string>) => [...s].every((v) => /^\d{1,3}$/.test(v));
  const short = (s: Set<string>) => digits(s) || [...s].every((v) => /^\p{L}{1,2}\d{0,2}$/u.test(v));
  let best: Parts | null = null;
  for (let c = 0; c + 1 < headers.length; c++) {
    const [aisle, bay, level] = [sets[c], sets[c + 1], sets[c + 2]];
    if (!aisle || !bay || aisle.size < 2 || aisle.size > 80 || !short(aisle)) continue;
    if (!digits(bay) || bay.size < 8 || bay.size > 200) continue;
    const three = !!level && short(level) && level.size > 1 && level.size <= 10 && level.size < bay.size;
    const lettered = !digits(aisle);
    // Two bare columns of numbers could be anything.
    if (!three && !lettered) continue;
    const score = (three ? 0.6 : 0.5) + (lettered ? 0.1 : 0);
    if (!best || score > best.score) best = { cols: three ? [c, c + 1, c + 2] : [c, c + 1], score };
  }
  return best;
}

export type TripTrouble = "per-row" | "shared" | "splits-orders";

/**
 * Why a "trip" column does not name walks, or null when it does. A number
 * that changes on every row is a task. One that several people work on at once
 * is a wave or a route. One that changes inside most orders is a lot or a box. A cart that goes from one person to the next is
 * neither. With no orders to go by, a shared number is still the best there is.
 */
export function tripTrouble(table: Table, mapping: ColumnMapping, col: number): TripTrouble | null {
  const cell = (r: string[], c: number | null) => (c === null ? "" : (r[c] ?? "").trim());
  const rows = table.rows.filter((r) => cell(r, col) !== "");
  const lines = new Set(rows.map((r) => cell(r, col)));
  if (rows.length >= 20 && lines.size > rows.length * 0.8) return "per-row";
  if (mapping.order === null) return null;

  const inOrder = new Map<string, { n: number; ids: Set<string> }>();
  for (const r of rows) {
    const order = cell(r, mapping.order);
    if (!order) continue;
    const key = `${order}|${cell(r, mapping.picker)}`;
    const o = inOrder.get(key) ?? { n: 0, ids: new Set<string>() };
    o.n++;
    o.ids.add(cell(r, col));
    inOrder.set(key, o);
  }
  const longer = [...inOrder.values()].filter((o) => o.n > 1);
  if (longer.length >= 10 && longer.filter((o) => o.ids.size > 1).length > longer.length / 2) return "splits-orders";
  if (mapping.picker === null) return null;

  // Whatever the order of the file, look at each number along the clock.
  const byTime = clockOrder(rows.map((r) => cell(r, mapping.time)), rows.map((r) => cell(r, mapping.date)));
  const seen = new Map<string, { n: number; changes: number; who: string; people: Set<string> }>();
  for (const i of byTime) {
    const [key, who] = [cell(rows[i], col), cell(rows[i], mapping.picker)];
    if (!who) continue;
    const s = seen.get(key);
    if (!s) seen.set(key, { n: 1, changes: 0, who, people: new Set([who]) });
    else {
      s.n++;
      if (s.who !== who) s.changes++;
      s.who = who;
      s.people.add(who);
    }
  }
  const busy = [...seen.values()].filter((s) => s.n > 1);
  const mixed = busy.filter((s) => s.changes > Math.max(s.people.size - 1, s.n * 0.25));
  return mixed.length > busy.length * 0.3 ? "shared" : null;
}

/**
 * A column nobody uses whose values behave like the number of a cart: one
 * person holds each for a stretch, with several orders on it, and takes
 * another one after that. Null when there is none, or when nothing is left to ask.
 */
export function cartLike(table: Table, mapping: ColumnMapping): string | null {
  if (mapping.tour !== null || mapping.order === null || mapping.picker === null) return null;
  const { rows: filter, locParts = [], ...roles } = mapping;
  const used = new Set<number | null>([...Object.values(roles), ...locParts, filter?.col ?? null]);
  const cell = (r: string[], c: number | null) => (c === null ? "" : (r[c] ?? "").trim());
  const kept = keeper(mapping);
  const rows = table.rows.filter((r) => kept(r) && cell(r, mapping.picker) && cell(r, mapping.order));
  if (rows.length < 30) return null;
  let byTime: number[] | null = null;
  for (const [c, h] of table.headers.entries()) {
    const names = matchHeader(h);
    if (used.has(c) || isRowKind(h) || isFlag(h) || isPlace(h) || locPart(h) || ["time", "date", "loc", "sku", "qty", "picker", "order"].some((r) => (names[r as Role] ?? 0) > 0.7)) continue;
    const filled = rows.filter((r) => cell(r, c)).length;
    const distinct = new Set(rows.map((r) => cell(r, c))).size;
    if (filled < rows.length * 0.8 || distinct < 5 || distinct > rows.length / 4) continue;
    byTime ??= clockOrder(rows.map((r) => cell(r, mapping.time)), rows.map((r) => cell(r, mapping.date)));
    // A stretch is one person's rows with the same value, whatever others do meanwhile.
    const now = new Map<string, { value: string; n: number; orders: Set<string> }>();
    const stretches: { value: string; n: number; orders: Set<string>; who: string }[] = [];
    for (const i of byTime) {
      const [who, value, order] = [cell(rows[i], mapping.picker), cell(rows[i], c), cell(rows[i], mapping.order)];
      const s = now.get(who);
      if (s?.value === value) {
        s.n++;
        s.orders.add(order);
      } else {
        const next = { value, n: 1, orders: new Set([order]), who };
        now.set(who, next);
        stretches.push(next);
      }
    }
    const people = new Set(stretches.map((s) => s.who)).size;
    const several = stretches.filter((s) => s.orders.size > 1).length;
    if (stretches.length < people * 2 || rows.length < stretches.length * 4 || several < stretches.length * 0.6) continue;
    if (tripTrouble(table, mapping, c) === null) return h;
  }
  return null;
}

/** The rows in the order of their times. In the order of the file where there are none. */
function clockOrder(times: string[], dates: string[]): number[] {
  const time = clockReader(times, dates.some(Boolean));
  const date = new TimeReader(dates);
  const at = times.map((s, i) => {
    const ok = time.read(s);
    let day = ok ? time.day : NaN;
    if (Number.isNaN(day)) day = date.read(dates[i]) ? date.day : 0;
    const tod = ok && !Number.isNaN(time.tod) ? time.tod : date.tod;
    return day + (Number.isNaN(tod) ? 0 : tod);
  });
  return at.map((_, i) => i).sort((a, b) => at[a] - at[b] || a - b);
}

/** 0..1 for each role, from the values only. 0 means the values rule the role out. */
function valueScores(all: string[], namedTime: boolean): Record<Role, number> {
  const out: Record<Role, number> = { time: 0, date: 0, picker: 0, order: 0, tour: 0, loc: 0, sku: 0, qty: 0 };
  const values = all.filter(Boolean);
  const n = values.length;
  if (!n) return out;
  const few = n < 30;
  const first = new Map<string, number>();
  const last = new Map<string, number>();
  const count = new Map<string, number>();
  values.forEach((v, i) => {
    if (!first.has(v)) first.set(v, i);
    last.set(v, i);
    count.set(v, (count.get(v) ?? 0) + 1);
  });
  const distinct = count.size;

  // Location: several short lists of values glued together.
  const pattern = guessLocationPattern([...count.keys()]);
  if (pattern.roles.includes("aisle") && distinct > 1) {
    const seen = pattern.roles.map(() => new Set<string>());
    for (const v of count.keys()) splitLocation(v, pattern)?.forEach((t, i) => seen[i].add(t));
    const most = (role: string) => Math.max(0, ...pattern.roles.map((r, i) => (r === role ? seen[i].size : 0)));
    const moving = seen.filter((s) => s.size > 1).length;
    out.loc = pattern.fit * (moving >= 3 ? 1 : moving === 2 ? 0.85 : 0.3);
    if (most("aisle") > 80) out.loc *= 0.6;
    if (pattern.split.mode === "fixed" && (most("bay") >= 99 || most("level") > 8)) out.loc *= 0.5;
    if (most("slot") > 12) out.loc *= 0.6;
  } else out.loc = 0.1;

  // Time.
  let t = new TimeReader(values);
  // 080029 under a header that says time is a clock, not the day number 80029.
  if (namedTime && (t.fit < 0.95 || t.numeric > 0.5) && digitClock(values)) t = new TimeReader(values, { hms: true });
  const numericGuess = t.numeric > 0.5 && !namedTime;
  if (t.fit > 0.5) {
    const dateOnly = t.withTime < 0.1 || t.midnightOnly;
    const score = t.fit * (numericGuess ? 0.5 : 1);
    // "03-17-02" is a location code far more often than one of hundreds of different days.
    if (dateOnly) out.date = distinct > 100 || (out.loc > 0.8 && distinct > 40) ? 0.1 : score;
    else out.time = score;
    if (out.time > 0.7 || out.date > 0.7) out.loc *= 0.2;
  }

  // Quantity.
  const q = parseQuantities(values);
  const numeric = q.filter((x) => !Number.isNaN(x)).length / n;
  if (numeric > 0.8) {
    const sorted = [...q].filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
    const mid = sorted[sorted.length >> 1];
    out.qty = numeric * (mid <= 50 ? 1 : mid <= 1000 ? 0.6 : 0.2);
  }

  // People: a short list, seen over and over, usually words.
  const wordy = [...count.keys()].filter((v) => /^\p{L}[\p{L} .'’-]{2,}$/u.test(v)).length / distinct;
  const rare = distinct / n;
  out.picker = (few ? 0.8 : distinct <= 150 && rare < 0.2 ? 1 : rare < 0.4 ? 0.4 : 0.15) * (wordy > 0.7 ? 1 : 0.6) * (distinct === 1 ? 0.5 : 1);

  // Orders come and go; items turn up all day.
  let spread = 0;
  let repeated = 0;
  for (const [v, c] of count) {
    if (c < 2) continue;
    repeated++;
    spread += (last.get(v)! - first.get(v)!) / n;
  }
  spread = repeated ? spread / repeated : 0;
  const many = rare > 0.05 ? 1 : rare > 0.01 ? 0.7 : 0.3;
  out.order = few ? 0.6 : many * (repeated === 0 ? 0.6 : spread < 0.15 ? 1 : 0.4);
  out.sku = few ? 0.6 : many * (repeated === 0 ? 0.6 : spread > 0.25 ? 1 : 0.4);
  out.tour = few ? 0.6 : distinct === 1 ? 0.3 : 0.7;
  if (out.time > 0.7 && t.numeric < 0.5) out.picker = out.order = out.sku = out.tour = out.qty = 0;
  if (out.loc > 0.75) out.order *= 0.6;
  return out;
}

