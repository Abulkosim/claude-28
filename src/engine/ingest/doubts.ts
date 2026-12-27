import type { AuditResult, ColumnMapping, Doubt, FloorBuild, LocationPattern, Pick, Table, Tour } from "../types";
import { isTrip } from "./columns";
import { idColumn } from "./ids";
import { hasClock, locationValues } from "./picks";
import { parseQuantities } from "./quantity";
import { TimeReader } from "./time";
import { isRowKind, matchHeader } from "./words";

export interface Reading {
  table: Table;
  mapping: ColumnMapping;
  pattern: LocationPattern;
  /** The picks that have a stop, and the trips over them. */
  picks: Pick[];
  floor: FloorBuild;
  tours: Tour[];
}

/** Everything about a reading that a person should look at. Those that stop come first, and each kind comes once. */
export function readingDoubts(reading: Reading): Doubt[] {
  const out = [...timeDoubts(reading), ...tripDoubts(reading), ...floorDoubts(reading), ...rowDoubts(reading), ...sheetDoubts(reading.table)];
  return out.sort((a, b) => Number(b.level === "stop") - Number(a.level === "stop"));
}

/** What only the finished count can show. */
export function resultDoubts(result: AuditResult): Doubt[] {
  const { walked, best } = result.metres;
  const share = walked > 0 ? 1 - best / walked : 0;
  return share > 0.6 ? [{ kind: "high-waste", level: "warn", n: Math.round(share * 100) }] : [];
}

const middle = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0;

function timeDoubts({ table, mapping }: Reading): Doubt[] {
  if (mapping.time === null && mapping.date === null) return [{ kind: "no-time", level: "stop" }];
  for (const c of new Set([mapping.date, mapping.time])) {
    if (c === null) continue;
    const { dayFirstRows: n, monthFirstRows: m } = new TimeReader(table.rows.map((r) => r[c] ?? ""));
    if (Math.min(n, m) > Math.max(2, (n + m) * 0.05)) return [{ kind: "mixed-dates", level: "warn", n, m }];
  }
  return [];
}

function tripDoubts({ table, mapping, picks, tours }: Reading): Doubt[] {
  const out: Doubt[] = [];
  if (!picks.length) return out;
  if (mapping.picker === null && mapping.order === null && mapping.tour === null) out.push({ kind: "no-trip-column", level: "stop" });

  const sizes = tours.map((t) => t.picks.length);
  const usual = middle(sizes);
  // Trips cut by pauses alone are suspect sooner: people do walk an hour without a break.
  if (usual > (mapping.order === null && mapping.tour === null ? 60 : 150) || (tours.length === 1 && picks.length > 60)) out.push({ kind: "giant-trips", level: "stop", n: tours.length, m: usual });

  const single = sizes.filter((s) => s === 1).length;
  if (tours.length >= 20 && single > tours.length * 0.9) out.push({ kind: "one-pick-trips", level: "stop", n: single, m: tours.length });

  // Trips with lines in more than one place, but no way to tell which came first.
  const walks = tours.filter((t) => new Set(t.picks.map((p) => picks[p].loc)).size > 1);
  const still = hasClock(table, mapping) ? walks.filter((t) => t.start === t.end).length : walks.length;
  if (mapping.time !== null || mapping.date !== null) {
    if (walks.length >= 3 && still > walks.length * 0.5) out.push({ kind: "no-walk-order", level: "stop", n: still, m: walks.length });
  }

  const merged = tours.filter((t) => t.orders.length > 1 && !picks[t.picks[0]].tour).length;
  if (merged) out.push({ kind: "orders-merged", level: "warn", n: merged });

  if (mapping.tour === null) {
    const used = new Set(Object.values(mapping).flat());
    const cells = (c: number | null) => (c === null ? null : table.rows.map((r) => (r[c] ?? "").trim()));
    const passed = table.headers.find((h, c) => !used.has(c) && (matchHeader(h).tour ?? 0) > 0.7 && !isTrip(cells(c)!, cells(mapping.picker), cells(mapping.order)));
    if (passed) out.push({ kind: "trip-column-ignored", level: "warn", example: passed });
  }
  return out;
}

const DATE_LIKE = /^(?:\d{4}[-./]\d{1,2}[-./]\d{1,2}|\d{1,2}[-./]\d{1,2}[-./](?:19|20)\d{2}|\d{1,2}[-. ]\p{L}{3}(?:[-. ]\d{2,4})?)(?:[ T]\d{1,2}:\d{2}.*)?$/u;

function floorDoubts({ table, mapping, pattern, picks, floor }: Reading): Doubt[] {
  const out: Doubt[] = [];
  const all = locationValues(table, mapping).filter(Boolean);
  if (!picks.length) return [{ kind: "nothing-placed", level: "stop", n: table.meta.totalRows }];
  const total = table.meta.totalRows - returned(table, mapping).length;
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
  if (floor.bays >= 40 && bays.size < floor.bays * 0.15 && picks.length >= 100) out.push({ kind: "sparse-bays", level: "warn", n: bays.size, m: floor.bays });

  // One running number, cut into an aisle and a bay that nobody ever meant.
  const running = pattern.roles.length === 1 || (pattern.split.mode === "fixed" && oneNumber(pattern));
  const thin = spots.size < aisles * floor.bays * 0.08 && picks.length >= 100;
  if (running && (thin || pattern.roles.length === 1)) out.push({ kind: "opaque-locations", level: "warn", example: pattern.examples[0]?.code });
  else if (thin && aisles > 20) out.push({ kind: "sparse-floor", level: "warn", n: spots.size, m: aisles * floor.bays });

  if (pattern.roles.includes("ignore") && aisles > floor.bays && fixedPart(pattern)) out.push({ kind: "short-aisles", level: "warn", n: aisles, m: floor.bays });
  return out;
}

/** True when the codes were one run of digits, apart from a label that never changes. */
function oneNumber({ examples }: LocationPattern): boolean {
  const shapes = new Set(examples.map((e) => e.code.replace(/\d+/g, "9")));
  return shapes.size === 1 && [...shapes][0].split("9").length === 2;
}

/** True when a part marked "ignore" is the same in every example. */
function fixedPart({ roles, examples }: LocationPattern): boolean {
  const first = roles.findIndex((r) => r === "aisle");
  return roles.some((r, i) => r === "ignore" && i < first && new Set(examples.map((e) => e.tokens[i])).size === 1);
}

/** The quantities below zero, as written. */
function returned(table: Table, { qty }: ColumnMapping): string[] {
  if (qty === null) return [];
  const cells = table.rows.map((r) => (r[qty] ?? "").trim());
  const quantities = parseQuantities(cells);
  return cells.filter((_, i) => quantities[i] < 0);
}

function rowDoubts({ table, mapping }: Reading): Doubt[] {
  const out: Doubt[] = [];
  const filled = (["picker", "order", "tour"] as const)
    .map((role) => ({ n: idColumn(table, mapping, role)?.filled ?? 0, name: table.headers[mapping[role] ?? -1] }))
    .filter((f) => f.n > 0);
  if (filled.length) out.push({ kind: "filled-down", level: "warn", n: Math.max(...filled.map((f) => f.n)), example: filled.map((f) => f.name).join(", ") });
  const back = returned(table, mapping);
  if (back.length) out.push({ kind: "returns", level: "warn", n: back.length, example: back[0] });
  const used = new Set(Object.values(mapping).flat());
  for (const [c, h] of table.headers.entries()) {
    if (used.has(c) || !isRowKind(h)) continue;
    const kinds = new Set(table.rows.map((r) => (r[c] ?? "").trim()).filter(Boolean));
    if (kinds.size < 2 || kinds.size > 25) continue;
    out.push({ kind: "mixed-rows", level: "warn", n: kinds.size, example: h });
    break;
  }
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
