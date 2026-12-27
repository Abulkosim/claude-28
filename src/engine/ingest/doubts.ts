import { depotStop, distance } from "../layout";
import type { AuditResult, ColumnMapping, Doubt, FloorBuild, LocationPattern, Pick, PicksBuild, Table, Tour, TripSummary } from "../types";
import { tripTrouble, zoneWanders } from "./columns";
import { idColumn } from "./ids";
import { locationValues } from "./picks";
import { rowKinds } from "./rows";
import { splitLocation } from "./location";
import { TimeReader } from "./time";
import { grainOf, LONGEST, middle, type OtherReading, TOP_SPEED } from "./tours";
import { locPart, matchHeader } from "./words";

export interface Reading {
  table: Table;
  mapping: ColumnMapping;
  pattern: LocationPattern;
  /** What `buildPicks` gave. */
  built: PicksBuild;
  /** The picks that have a stop, and the trips over them. */
  picks: Pick[];
  floor: FloorBuild;
  tours: Tour[];
  trips: TripSummary;
  other: OtherReading | null;
}

/** Everything about a reading that a person should look at. Those that stop come first, and each kind comes once. */
export function readingDoubts(reading: Reading): Doubt[] {
  const out = [...timeDoubts(reading), ...tripDoubts(reading), ...walkDoubts(reading), ...floorDoubts(reading), ...rowDoubts(reading), ...sheetDoubts(reading.table)];
  return out.sort((a, b) => Number(b.level === "stop") - Number(a.level === "stop"));
}

/** What only the finished count can show. */
export function resultDoubts(result: AuditResult): Doubt[] {
  const { walked, best } = result.metres;
  const share = walked > 0 ? 1 - best / walked : 0;
  return share > 0.6 ? [{ kind: "high-waste", level: "warn", n: Math.round(share * 100) }] : [];
}

function timeDoubts({ table, mapping, built }: Reading): Doubt[] {
  if (mapping.time === null && mapping.date === null) return [{ kind: "no-time", level: "stop" }];
  const stray = built.left?.stray;
  if (stray?.count) return [{ kind: "stray-dates", level: "warn", n: stray.count, example: stray.example }, ...dateStyles(table, mapping)];
  return dateStyles(table, mapping);
}

function dateStyles(table: Table, mapping: ColumnMapping): Doubt[] {
  for (const c of new Set([mapping.date, mapping.time])) {
    if (c === null) continue;
    const { dayFirstRows: n, monthFirstRows: m } = new TimeReader(table.rows.map((r) => r[c] ?? ""));
    if (Math.min(n, m) > Math.max(2, (n + m) * 0.05)) return [{ kind: "mixed-dates", level: "warn", n, m }];
  }
  return [];
}

function tripDoubts({ table, mapping, picks, tours, trips, other }: Reading): Doubt[] {
  const out: Doubt[] = [];
  if (!picks.length) return out;
  if (mapping.picker === null && mapping.order === null && mapping.tour === null) out.push({ kind: "no-trip-column", level: "stop" });

  const { picksPerTrip, minutesPerTrip } = trips;
  // A real cart can hold hundreds of picks, if they don't take all day. Trips cut by pauses alone
  // are suspect sooner: people do walk an hour without a break.
  const most = trips.rule === "pauses" ? 60 : minutesPerTrip === null ? 150 : LONGEST.picks;
  if (picksPerTrip > most || (tours.length === 1 && picks.length > 60)) out.push({ kind: "giant-trips", level: "stop", n: tours.length, m: picksPerTrip });
  else if (minutesPerTrip !== null && minutesPerTrip * 60_000 > LONGEST.ms) out.push({ kind: "long-trips", level: "stop", n: tours.length, m: Math.round(minutesPerTrip / 6) / 10 });

  const single = tours.filter((t) => t.picks.length === 1).length;
  if (trips.rule === "orders" && picks.every((p) => !p.picker) && tours.length > 1) out.push({ kind: "no-picker-column", level: single >= tours.length / 2 ? "stop" : "warn", n: tours.length });
  if (tours.length >= 20 && single > tours.length * 0.9) out.push({ kind: "one-pick-trips", level: "warn", n: single, m: tours.length });

  // In turns, an order comes back. One after another, each comes once.
  const turns = tours.filter((t) => t.orders.length > 1 && !picks[t.picks[0]].tour && t.picks.filter((p, i) => i > 0 && picks[p].order !== picks[t.picks[i - 1]].order).length >= t.orders.length).length;
  if (turns) out.push({ kind: "orders-merged", level: "warn", n: turns });
  if (other) out.push({ kind: "two-readings", level: "warn", n: tours.length, m: other.trips, values: [trips.rule, other.rule], ...(mapping.tour === null ? {} : { example: table.headers[mapping.tour] }) });

  if (mapping.tour === null) {
    const { rows: _, locParts = [], ...roles } = mapping;
    const used = new Set<number | null>([...Object.values(roles), ...locParts]);
    for (const [c, h] of table.headers.entries()) {
      if (used.has(c) || !((matchHeader(h).tour ?? 0) > 0.7)) continue;
      const reason = tripTrouble(table, mapping, c);
      if (!reason) continue;
      // One pick a trip, whichever column says so.
      if (reason === "per-row" && new Set(table.rows.map((r) => (r[c] ?? "").trim()).filter(Boolean)).size === tours.length) continue;
      out.push({ kind: "trip-column-ignored", level: "warn", example: h, reason });
      break;
    }
  }
  return out;
}

/** Pauses longer than this are breaks and other work, not walking. */
const PAUSE = 15 * 60_000;
/** Metres a second. Nobody walks this fast with a cart. */
const RUN = 3;

/** Compares the walk with the clock: over the whole shift, and move by move. */
function walkDoubts({ mapping, built, picks, floor, tours }: Reading): Doubt[] {
  const walks = tours.filter((t) => new Set(t.picks.map((p) => picks[p].loc)).size > 1);
  const still = built.clock !== false ? walks.filter((t) => t.start === t.end).length : walks.length;
  if (mapping.time !== null || mapping.date !== null) {
    // Lines in more than one place, but no way to tell which came first.
    if (walks.length >= 3 && still > walks.length * 0.5) return [{ kind: "no-walk-order", level: "stop", n: still, m: walks.length }];
  }
  if (built.clock === false) return [];

  const door = depotStop(floor.layout);
  const stop = (p: number) => floor.stops[picks[p].loc];
  const grain = grainOf(picks);
  let metres = 0;
  let ms = 0;
  let legs = 0;
  let moves = 0;
  let fast = 0;
  // Too fast even on a floor a quarter of the size: that is the clock, not the floor.
  let atOnce = 0;
  const leg = (from: number, to: number, walk: number) => {
    const t = picks[to].t - picks[from].t;
    if (t < 0 || t > PAUSE) return;
    metres += walk;
    ms += t;
    legs++;
  };
  const last = new Map<string, number>();
  for (const t of tours) {
    // Without a name, the trip before may be someone else's.
    const before = t.picker === "" ? undefined : last.get(t.picker);
    if (before !== undefined) leg(before, t.picks[0], distance(floor.layout, stop(before), door) + distance(floor.layout, door, stop(t.picks[0])));
    for (let i = 1; i < t.picks.length; i++) {
      const [from, to] = [t.picks[i - 1], t.picks[i]];
      const walk = distance(floor.layout, stop(from), stop(to));
      leg(from, to, walk);
      if (walk === 0) continue;
      moves++;
      const need = (walk / RUN) * 1000;
      const gap = picks[to].t - picks[from].t + grain;
      if (gap < need) fast++;
      if (gap < need / 4) atOnce++;
    }
    last.set(t.picker, t.picks[t.picks.length - 1]);
  }

  const speed = metres / (ms / 1000);
  const tooFar = legs >= 30 && ms >= 10 * 60_000 && speed > 1.4;
  if (tooFar && atOnce <= fast / 2) {
    const round = (x: number) => (x < 10 ? Math.round(x * 10) / 10 : Math.round(x));
    return [{ kind: "too-far-for-the-clock", level: speed > TOP_SPEED ? "stop" : "warn", n: round(metres / 1000), m: round(ms / 3_600_000) }];
  }
  if (moves < 20 || fast <= moves * 0.1) return [];
  return [{ kind: "scanned-later", level: fast > moves * 0.4 ? "stop" : "warn", n: fast, m: moves }];
}

const DATE_LIKE = /^(?:\d{4}[-./]\d{1,2}[-./]\d{1,2}|\d{1,2}[-./]\d{1,2}[-./](?:19|20)\d{2}|\d{1,2}[-. ]\p{L}{3}(?:[-. ]\d{2,4})?)(?:[ T]\d{1,2}:\d{2}.*)?$/u;

function floorDoubts({ table, mapping, pattern, built, picks, floor }: Reading): Doubt[] {
  const out: Doubt[] = [];
  const all = locationValues(table, mapping).filter(Boolean);
  if (!picks.length) return [{ kind: "nothing-placed", level: "stop", n: table.meta.totalRows }];
  const left = built.left;
  const total = table.meta.totalRows - (left ? left.filtered + left.returns.count + left.stray.count : 0);
  const lost = total - picks.length;
  if (lost > total * 0.05 && lost > 2) out.push({ kind: "many-left-out", level: lost > total / 2 ? "stop" : "warn", n: lost, m: total, example: floor.unknown[0]?.code });

  const dates = all.filter((v) => DATE_LIKE.test(v));
  if (dates.length > all.length * 0.02) out.push({ kind: "date-locations", level: dates.length > all.length / 2 ? "stop" : "warn", n: dates.length, m: all.length, example: dates[0] });

  const { crossAisles, aisles } = floor.layout;
  const depth = crossAisles[crossAisles.length - 1];
  if (depth > 150) out.push({ kind: "deep-floor", level: depth > 400 ? "stop" : "warn", n: Math.round(depth) });

  const spots = new Set<string>();
  const bays = new Set<number>();
  for (const s of Object.values(floor.stops)) {
    spots.add(`${s.aisle}|${s.y}`);
    bays.add(s.y);
  }
  const zone = zoneLeftOut(table, mapping);
  if (zone) out.push({ kind: "zone-left-out", level: "warn", example: zone });

  if (floor.bays >= 40 && bays.size < floor.bays * 0.15 && picks.length >= 100) out.push({ kind: "sparse-bays", level: "warn", n: bays.size, m: floor.bays });

  // One running number, cut into an aisle and a bay that nobody ever meant.
  const running = pattern.roles.length === 1 || (pattern.split.mode === "fixed" && oneNumber(pattern));
  const thin = spots.size < aisles * floor.bays * 0.08 && picks.length >= 100;
  if (running && (thin || pattern.roles.length === 1)) out.push({ kind: "opaque-locations", level: "warn", example: pattern.examples[0]?.code });
  else if (thin && aisles > 20 && picks.length > aisles * floor.bays) out.push({ kind: "sparse-floor", level: "warn", n: spots.size, m: aisles * floor.bays });

  const floors = floorsIn(pattern, Object.keys(floor.stops));
  if (floors) out.push({ kind: "several-floors", level: "warn", n: floors.length, values: floors });

  if (swapped(pattern, Object.keys(floor.stops), aisles, floor.bays)) out.push({ kind: "short-aisles", level: "warn", n: aisles, m: floor.bays });
  return out;
}

/** True when the bay seems to stand before the aisle: letters where the bay is, or many very short aisles. */
function swapped(pattern: LocationPattern, codes: string[], aisles: number, bays: number): boolean {
  const [aisle, bay] = [pattern.roles.indexOf("aisle"), pattern.roles.indexOf("bay")];
  if (aisle < 0 || bay < 0 || aisles < 6 || bays < 2) return false;
  const cut = codes.map((c) => splitLocation(c, pattern)).filter((t) => t !== null);
  const lettered = (i: number) => cut.filter((t) => /^\p{L}+$/u.test(t[i])).length > cut.length * 0.9;
  const digits = (i: number) => cut.every((t) => /^\d+$/.test(t[i]));
  return (digits(aisle) && lettered(bay)) || (digits(aisle) && aisles >= 20 && aisles > bays * 2.5);
}

/** A column such as "Zone" that tells two shelves with the same code apart, or null. */
function zoneLeftOut(table: Table, mapping: ColumnMapping): string | null {
  if (mapping.loc === null) return null;
  const loc = mapping.loc;
  const { rows: _, locParts: __, ...roles } = mapping;
  const used = new Set<number | null>(Object.values(roles));
  for (const [c, h] of table.headers.entries()) {
    if (used.has(c) || locPart(h) !== "zone") continue;
    const zones = new Map<string, Set<string>>();
    for (const r of table.rows) {
      const [code, zone] = [(r[loc] ?? "").trim(), (r[c] ?? "").trim()];
      if (code && zone) zones.set(code, (zones.get(code) ?? new Set()).add(zone));
    }
    const shared = [...zones.values()].filter((z) => z.size > 1).length;
    if (shared >= Math.max(3, zones.size * 0.05) && !zoneWanders(table.headers, table.rows, [c, loc])) return h;
  }
  return null;
}

/** True when the codes were one run of digits, apart from a label that never changes. */
function oneNumber({ examples }: LocationPattern): boolean {
  const shapes = new Set(examples.map((e) => e.code.replace(/\d+/g, "9")));
  return shapes.size === 1 && [...shapes][0].split("9").length === 2;
}

const FLOOR_NAME = /^(?:\d{1,2}(?:F|FL|ЭТ|ЭТАЖ|QAVAT)|(?:F|FL|L|LVL|LEVEL|FLOOR|Э|ЭТ|ЭТАЖ)\d{1,2}|MEZZ?(?:ANINE)?|МЕЗ(?:ОНИН)?|GR?F|GRND|GROUND|UPPER|LOWER|\d{1,2}(?:楼|层))$/u;

/**
 * The floors or buildings in front of the aisle, or null. Either they are
 * named like floors, or the same aisles come back under each of them.
 */
function floorsIn(pattern: LocationPattern, codes: string[]): string[] | null {
  const aisle = pattern.roles.indexOf("aisle");
  if (aisle < 1) return null;
  const under = new Map<string, Set<string>>();
  for (const code of codes) {
    const tokens = splitLocation(code, pattern)?.map((t) => t.toUpperCase());
    if (!tokens) continue;
    const front = tokens.slice(0, aisle).filter((_, i) => pattern.roles[i] === "zone").join("");
    if (!front) return null;
    under.set(front, (under.get(front) ?? new Set()).add(tokens[aisle]));
  }
  const fronts = [...under.keys()].sort();
  if (fronts.length < 2 || fronts.length > 8) return null;
  if (fronts.every((f) => FLOOR_NAME.test(f))) return fronts;
  const all = new Set([...under.values()].flatMap((s) => [...s]));
  const shared = [...all].filter((a) => fronts.filter((f) => under.get(f)!.has(a)).length > 1).length;
  return all.size > 1 && shared > all.size / 2 ? fronts : null;
}

function rowDoubts({ table, mapping, built }: Reading): Doubt[] {
  const out: Doubt[] = [];
  const filled = (["picker", "order", "tour"] as const)
    .map((role) => ({ n: idColumn(table, mapping, role)?.filled ?? 0, name: table.headers[mapping[role] ?? -1] }))
    .filter((f) => f.n > 0);
  if (filled.length) out.push({ kind: "filled-down", level: "warn", n: Math.max(...filled.map((f) => f.n)), example: filled.map((f) => f.name).join(", ") });

  const { filtered = 0, returns, flipped = 0 } = built.left ?? {};
  const rows = table.meta.totalRows;
  if (returns?.count) out.push({ kind: "returns", level: "warn", n: returns.count, example: returns.example });
  if (flipped) out.push({ kind: "negative-quantities", level: "warn", n: flipped, m: rows - filtered });
  if (mapping.rows && filtered) out.push({ kind: "rows-filtered", level: "warn", n: filtered, m: rows, example: table.headers[mapping.rows.col], values: mapping.rows.keep });
  else if (!mapping.rows) {
    const mixed = rowKinds(table, mapping)[0];
    if (mixed) out.push({ kind: "mixed-rows", level: "warn", n: mixed.values.filter((v) => v.value).length, example: mixed.header });
  }
  if (table.meta.headerRow < 0) out.push({ kind: "no-header", level: "warn" });
  return out;
}

function sheetDoubts({ meta }: Table): Doubt[] {
  const sheets = meta.sheets ?? [];
  const read = sheets.filter((s) => s.read);
  if (!read.length) return [];
  const out: Doubt[] = [];
  const names = read.map((s) => s.name).join(", ");
  if (read.length > 1) out.push({ kind: "sheets-joined", level: "warn", n: read.length, example: names });
  const others = sheets.filter((s) => s.log && !s.read && !s.hidden).length;
  if (others) out.push({ kind: "other-sheets", level: "warn", n: others, example: names });
  else if (read[0] !== sheets.find((s) => !s.hidden && s.rows > 0)) out.push({ kind: "not-first-sheet", level: "warn", example: read[0].name });
  return out;
}
