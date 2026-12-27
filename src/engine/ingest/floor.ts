import { DEFAULT_FLOOR, type FloorBuild, type FloorParams, type LocationPattern, type Pick, type Stop } from "../types";
import { ordinal, splitLocation } from "./location";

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

interface Place {
  code: string;
  count: number;
  key: string;
  bay: number;
}

const positive = (x: number, fallback: number) => (Number.isFinite(x) && x > 0 ? x : fallback);

/** Location codes to a floor plan. */
export function buildFloor(picks: Pick[], pattern: LocationPattern, params: FloorParams): FloorBuild {
  const counts = new Map<string, number>();
  for (const p of picks) counts.set(p.loc, (counts.get(p.loc) ?? 0) + 1);

  const unknown: { code: string; count: number }[] = [];
  let places: Place[] = [];
  const bayAt = pattern.roles.indexOf("bay");
  const labels = new Map<string, string>();
  for (const [code, count] of counts) {
    const tokens = bayAt < 0 ? null : splitLocation(code, pattern);
    const bay = tokens ? ordinal(tokens[bayAt]) : NaN;
    if (!tokens || Number.isNaN(bay)) {
      unknown.push({ code, count });
      continue;
    }
    const parts = tokens.filter((_, i) => pattern.roles[i] === "aisle" || pattern.roles[i] === "zone").map((t) => t.toUpperCase());
    // Excel drops leading zeros, so "03" and "3" are the same aisle.
    const key = parts.map((t) => t.replace(/^0+(?=\d)/, "")).join("-");
    const label = parts.join("-");
    if (label.length > (labels.get(key)?.length ?? -1)) labels.set(key, label);
    places.push({ code, count, key, bay });
  }

  // А-12 typed on a Russian keyboard and A-12 on an English one are one aisle,
  // but only when the file mixes both. A fully Cyrillic floor keeps its own order.
  const keys = [...labels.keys()];
  const cyrillic = keys.filter((k) => /[\u0400-\u04ff]/.test(k));
  if (cyrillic.length && keys.some((k) => /[A-Z]/.test(k)) && cyrillic.every((k) => !/[\u0400-\u04ff]/.test(toLatin(k)))) {
    for (const p of places) p.key = toLatin(p.key);
    for (const k of cyrillic) {
      if (!labels.has(toLatin(k))) labels.set(toLatin(k), toLatin(labels.get(k)!));
      labels.delete(k);
    }
  }

  const limit = strayBayLimit(places);
  if (limit < Infinity) {
    for (const p of places) if (p.bay > limit) unknown.push({ code: p.code, count: p.count });
    places = places.filter((p) => p.bay <= limit);
  }
  unknown.sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : 1));

  const present = new Set(places.map((p) => p.key));
  const sorted = [...present].sort(naturalCompare);
  const aisleNames: string[] = [];
  const aisleOf = new Map<string, number>();
  sorted.forEach((k, i) => {
    const a = params.pairedRacks ? i >> 1 : i;
    aisleOf.set(k, a);
    aisleNames[a] = aisleNames[a] === undefined ? labels.get(k)! : `${aisleNames[a]}/${labels.get(k)}`;
  });

  let minBay = Infinity;
  for (const p of places) minBay = Math.min(minBay, p.bay);
  // 1 faces 2 and 3 faces 4, also when bay 1 never shows up in the log.
  if (params.oddEvenFacing && minBay > 0 && minBay % 2 === 0) minBay--;
  const position = (bay: number) => (params.oddEvenFacing ? Math.floor((bay - minBay) / 2) : bay - minBay);

  let bays = 1;
  for (const p of places) bays = Math.max(bays, position(p.bay) + 1);

  const bayLength = positive(params.bayLength, DEFAULT_FLOOR.bayLength);
  const cross = Number.isFinite(params.crossAisleWidth) && params.crossAisleWidth >= 0 ? params.crossAisleWidth : DEFAULT_FLOOR.crossAisleWidth;
  const every = params.crossEvery !== null && params.crossEvery >= 1 ? Math.floor(params.crossEvery) : Infinity;
  const middles = every === Infinity ? 0 : Math.floor((bays - 1) / every);
  const crossAisles = [0];
  for (let k = 1; k <= middles; k++) crossAisles.push(k * every * bayLength + k * cross);
  crossAisles.push(bays * bayLength + (middles + 1) * cross);

  const stops: Record<string, Stop> = {};
  for (const p of places) {
    const pos = position(p.bay);
    stops[p.code] = {
      aisle: aisleOf.get(p.key)!,
      y: cross / 2 + (pos + 0.5) * bayLength + (every === Infinity ? 0 : Math.floor(pos / every)) * cross,
    };
  }

  const aisles = Math.max(1, aisleNames.length);
  const { depot } = params;
  const named = depot === "left" ? 0 : depot === "right" ? aisles - 1 : depot === "middle" ? Math.floor((aisles - 1) / 2) : Math.round(depot);
  return {
    layout: {
      aisles,
      aislePitch: positive(params.aislePitch, DEFAULT_FLOOR.aislePitch),
      crossAisles,
      depotAisle: Math.min(aisles - 1, Math.max(0, Number.isFinite(named) ? named : 0)),
      aisleWidth: params.aisleWidth,
      crossAisleWidth: cross,
    },
    stops,
    aisleNames: aisleNames.length ? aisleNames : [""],
    bays,
    unknown,
  };
}

/**
 * Systems park goods in made-up places such as A-999-1. One of those would
 * stretch the floor to a kilometre. Bays far beyond a wide gap, holding
 * almost none of the picks, are not real bays. Returns the last real bay.
 */
function strayBayLimit(places: Place[]): number {
  const byBay = new Map<number, number>();
  let total = 0;
  for (const p of places) {
    byBay.set(p.bay, (byBay.get(p.bay) ?? 0) + p.count);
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
