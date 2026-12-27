/**
 * The far side of the seam: file to table to verdict. Runs in a worker, or on
 * the page itself where workers are blocked. Knows nothing of screens.
 */
import { audit } from "../engine/audit";
import { guessColumns, guessLocationPattern, locationValues, prepare, rowKinds, resultDoubts, ReadError, readTable, splitLocation } from "../engine/ingest/index";
import { SAMPLE } from "../engine/synth";
import { DEFAULT_FLOOR, type AuditParams, type AuditResult, type ColumnMapping, type LocationPattern, type Progress, type Table, type TokenRole } from "../engine/types";
import { ReadFailure, type Dates, type OnWork, type Opened, type Preview, type Settings, type Source, type Tally } from "./seam";

/** The log on screen and the one being opened. Anything older is read again if it is asked for. */
const KEEP = 2;
const tables = new Map<string, Table>();

async function tableOf(source: Source): Promise<Table> {
  const key = JSON.stringify([source.id, source.sheet]);
  const known = tables.get(key);
  if (known) {
    tables.delete(key);
    tables.set(key, known);
    return known;
  }
  const bytes = source.file ? new Uint8Array(await source.file.arrayBuffer()) : new TextEncoder().encode(SAMPLE.csv());
  let table: Table;
  try {
    table = readTable(bytes, source.file?.name ?? SAMPLE.fileName, { sheet: source.sheet });
  } catch (e) {
    if (!(e instanceof ReadError)) throw e;
    throw new ReadFailure(e.code === "old-excel" && (e.detail === "password" || e.detail === "html") ? e.detail : e.code);
  }
  tables.set(key, table);
  for (const old of [...tables.keys()].slice(0, -KEEP)) tables.delete(old);
  return table;
}

export async function open(source: Source, onWork: OnWork): Promise<Opened> {
  const table = await tableOf(source);
  onWork({ stage: "reading", done: table.meta.totalRows, total: 0 });
  const { mapping, confidence } = guessColumns(table);
  return {
    id: source.id,
    sample: !source.file,
    fileName: source.file?.name ?? SAMPLE.fileName,
    rows: table.meta.totalRows,
    headers: table.headers,
    samples: table.headers.map((_, c) => someValues(table, c)),
    confidence,
    sheets: table.meta.sheets ?? [],
    settings: { mapping, pattern: guessLocationPattern(locationValues(table, mapping)), floor: source.file ? DEFAULT_FLOOR : SAMPLE.floor, trips: { rule: "auto" }, monthFirst: false },
  };
}

function someValues(table: Table, column: number): string[] {
  const seen = new Set<string>();
  for (const row of table.rows) {
    const v = (row[column] ?? "").trim();
    if (v) seen.add(v);
    if (seen.size === 3) break;
  }
  return [...seen];
}

export async function guess(source: Source, mapping: ColumnMapping, split?: LocationPattern["split"]): Promise<LocationPattern> {
  const codes = locationValues(await tableOf(source), mapping);
  return split ? cutAs(codes, split) : guessLocationPattern(codes);
}

/** The pattern for a way of cutting the person chose: the parts, a guess at what they mean, and fresh examples. */
export function cutAs(codes: string[], split: LocationPattern["split"]): LocationPattern {
  const all = [...new Set(codes)].filter(Boolean);
  const blank = (n: number): LocationPattern => ({ split, roles: Array<TokenRole>(n).fill("ignore"), fit: 0, examples: [] });
  // The number of parts most codes come to.
  let parts = 1;
  let most = -1;
  for (let n = 1; n <= 8; n++) {
    const fits = all.reduce((k, code) => k + (splitLocation(code, blank(n)) ? 1 : 0), 0);
    if (fits > most) [parts, most] = [n, fits];
  }
  const cuts = all.map((code) => ({ code, tokens: splitLocation(code, blank(parts)) })).filter((c): c is { code: string; tokens: string[] } => c.tokens !== null);
  // The engine's own guess, asked about codes that are already cut this way.
  const asked = guessLocationPattern(cuts.map((c) => c.tokens.join("-")));
  const roles = asked.split.mode === "sep" && asked.roles.length === parts ? asked.roles : (["aisle", "bay", "level", "slot"] as TokenRole[]).slice(0, parts).concat(Array<TokenRole>(Math.max(0, parts - 4)).fill("ignore"));
  const step = Math.max(1, Math.floor(cuts.length / 5));
  const pattern = { split, roles, fit: 0, examples: cuts.filter((_, i) => i % step === 0).slice(0, 5) };
  return { ...pattern, fit: fitOf(all, pattern) };
}

const fitOf = (codes: string[], pattern: LocationPattern) => (codes.length ? codes.reduce((k, code) => k + (splitLocation(code, pattern) ? 1 : 0), 0) / codes.length : 0);

const DAY_OR_MONTH = /^(\s*)(\d{1,2})([-./])(\d{1,2})\3(\d{4}|\d{2})(?!\d)/;

/** The table with 03/04/2026 written out as 2026-03-04, for a file whose dates read both ways. */
function monthFirst(table: Table, mapping: ColumnMapping): Table {
  const columns = [mapping.time, mapping.date].filter((c): c is number => c !== null);
  const rows = table.rows.map((row) => {
    const next = [...row];
    for (const c of columns) next[c] = (row[c] ?? "").replace(DAY_OR_MONTH, (_, pad, m, _sep, d, y) => `${pad}${y.length === 2 ? `20${y}` : y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`);
    return next;
  });
  return { ...table, rows };
}

function datesOf(table: Table, { mapping, monthFirst: flipped }: Settings, format: string | null): Dates {
  const values = [mapping.date, mapping.time].flatMap((c) => (c === null ? [] : someValues(table, c)));
  const example = values.map((v) => DAY_OR_MONTH.exec(v)?.[0].trim()).find(Boolean) ?? "";
  if (flipped && example) return { order: ["month", "day", "year"], sep: DAY_OR_MONTH.exec(example)![3], unsure: true, example };
  if (format === "time only, no date") return { order: "none", sep: "", unsure: false, example };
  if (format === "daymonthyear, no separators") return { order: ["day", "month", "year"], sep: "", unsure: false, example };
  if (format === "yearmonthday, no separators") return { order: ["year", "month", "day"], sep: "", unsure: false, example };
  const named = /^(day|month|year)([-./])(day|month|year)\2(day|month|year)/.exec(format ?? "");
  if (!named) return { order: null, sep: "", unsure: false, example };
  return { order: [named[1], named[3], named[4]] as Dates["order"], sep: named[2], unsure: format!.endsWith("(assumed)"), example };
}

async function read(source: Source, settings: Settings) {
  const raw = await tableOf(source);
  const table = settings.monthFirst ? monthFirst(raw, settings.mapping) : raw;
  return { raw, table, ...prepare(table, settings.mapping, settings.pattern, settings.floor, settings.trips) };
}

export async function preview(source: Source, settings: Settings): Promise<Preview> {
  const { raw, table, picks, tours, trips, floor, issues, timeFormat, doubts, noClock } = await read(source, settings);
  let from = Infinity;
  let to = -Infinity;
  for (const p of picks) {
    from = Math.min(from, p.t);
    to = Math.max(to, p.t);
  }
  const codes = [...new Set(locationValues(table, settings.mapping))].filter(Boolean);
  return {
    floor,
    pattern: { ...settings.pattern, fit: fitOf(codes, settings.pattern) },
    issues,
    picks: picks.length,
    tours: tours.length,
    span: picks.length ? [from, to] : null,
    dates: datesOf(raw, settings, timeFormat),
    doubts,
    noClock,
    kinds: rowKinds(raw, settings.mapping),
    trips,
  };
}

/** The last count, so that changing only a cart or the number of swaps doesn't route every trip again. */
let last: { key: string; result: AuditResult } | null = null;

export async function count(source: Source, settings: Settings, params: AuditParams, onWork: OnWork): Promise<Tally> {
  const { raw, picks, tours, trips, floor, issues, doubts, noClock } = await read(source, settings);
  if (!picks.length) throw new Error("no picks");
  const input = { layout: floor.layout, stops: floor.stops, picks, tours, params, noClock };
  const key = JSON.stringify([source.id, source.sheet, settings.mapping, settings.pattern.split, settings.pattern.roles, settings.floor, settings.trips, settings.monthFirst]);
  const onProgress = (p: Progress) => {
    // Every start is passed on, so the page says what goes on now. The engine closes a step with 1/1, and the swaps at the limit even when fewer were found.
    if (p.done > 0 && p.stage !== "routes" && (p.total <= 1 || (p.stage === "slotting" && p.done === p.total))) return;
    onWork(p);
  };
  const result = audit(input, onProgress, last?.key === key ? last.result : undefined);
  last = { key, result };
  return { settings, input, result, aisleNames: floor.aisleNames, issues, unknown: floor.unknown, lost: Math.max(0, raw.meta.totalRows - picks.length), doubts: [...doubts, ...resultDoubts(result)], noClock, trips };
}
