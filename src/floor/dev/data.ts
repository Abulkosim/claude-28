import type { AuditInput, AuditResult, Layout, Pick, Stop, Tour, TourResult } from "../../engine/types";
import { DEFAULT_PARAMS } from "../../engine/types";
import { distance, routeLength } from "../../engine/layout";

/** Made-up shifts for looking at the drawing. The best order is a plain heuristic, not the real solver. */
export interface CaseSpec {
  seed: number;
  aisles: number;
  bays: number;
  blocks: number;
  picks: number;
  pickers: number;
  linesPerTrip: number;
  hours: number;
  depot: number;
  letters: boolean;
}

export interface Case {
  input: AuditInput;
  result: AuditResult;
  aisleNames: string[];
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function serpentine(stops: Stop[]): number[] {
  const order = stops.map((_, i) => i).sort((a, b) => stops[a].aisle - stops[b].aisle || stops[a].y - stops[b].y);
  const out: number[] = [];
  let up = true;
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j < order.length && stops[order[j]].aisle === stops[order[i]].aisle) j++;
    const part = order.slice(i, j);
    out.push(...(up ? part : part.reverse()));
    up = !up;
    i = j;
  }
  return out;
}

function nearest(layout: Layout, stops: Stop[]): number[] {
  const left = new Set(stops.map((_, i) => i));
  let at: Stop = { aisle: layout.depotAisle, y: layout.crossAisles[0] };
  const out: number[] = [];
  while (left.size) {
    let best = -1;
    let d = Infinity;
    for (const i of left) {
      const q = distance(layout, at, stops[i]);
      if (q < d) [d, best] = [q, i];
    }
    left.delete(best);
    out.push(best);
    at = stops[best];
  }
  return out;
}

function improve(layout: Layout, stops: Stop[], order: number[]): number[] {
  let cur = order;
  let len = routeLength(layout, stops, cur);
  for (let pass = 0; pass < 3; pass++) {
    let better = false;
    for (let i = 0; i < cur.length - 1; i++) {
      for (let j = i + 1; j < cur.length; j++) {
        const next = [...cur.slice(0, i), ...cur.slice(i, j + 1).reverse(), ...cur.slice(j + 1)];
        const l = routeLength(layout, stops, next);
        if (l < len - 1e-9) [cur, len, better] = [next, l, true];
      }
    }
    if (!better) break;
  }
  return cur;
}

export function makeCase(c: CaseSpec): Case {
  const rand = rng(c.seed);
  const bay = 1.2;
  const block = c.bays * bay + 2.4;
  const layout: Layout = {
    aisles: c.aisles,
    aislePitch: 3.4,
    crossAisles: Array.from({ length: c.blocks + 1 }, (_, i) => i * block),
    depotAisle: c.depot,
    aisleWidth: 1.6,
    crossAisleWidth: 2.4,
  };
  const aisleNames = Array.from({ length: c.aisles }, (_, i) =>
    c.letters ? String.fromCharCode(65 + (i % 26)) : String(i + 1).padStart(2, "0"),
  );
  const stops: Record<string, Stop> = {};
  const codes: string[] = [];
  for (let a = 0; a < c.aisles; a++)
    for (let b = 0; b < c.bays * c.blocks; b++) {
      const code = `${aisleNames[a]}-${String(b + 1).padStart(2, "0")}`;
      stops[code] = { aisle: a, y: Math.floor(b / c.bays) * block + 1.2 + ((b % c.bays) + 0.5) * bay };
      codes.push(code);
    }
  // A few aisles hold most of the fast movers, and they are not the ones by the door.
  const heat = codes.map((code) => {
    const s = stops[code];
    const lane = 0.25 + 1.6 * Math.exp(-(((s.aisle - c.aisles * 0.62) / (c.aisles * 0.16)) ** 2)) + (s.aisle % 5 === 1 ? 0.7 : 0);
    return lane * Math.pow(rand(), 5) + 0.012;
  });
  const cum: number[] = [];
  heat.reduce((s, h, i) => (cum[i] = s + h), 0);
  const draw = () => {
    const x = rand() * cum[cum.length - 1];
    let lo = 0;
    let hi = cum.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (cum[m] < x) lo = m + 1;
      else hi = m;
    }
    return codes[lo];
  };

  const day = Date.UTC(2025, 9, 14, 6, 0);
  const picks: Pick[] = [];
  const tours: Tour[] = [];
  const results: TourResult[] = [];
  const clock = Array.from({ length: c.pickers }, () => day + rand() * 12 * 60_000);
  const break0 = day + (c.hours / 2) * 3_600_000;
  let order = 1000;
  while (picks.length < c.picks) {
    let who = 0;
    for (let i = 1; i < c.pickers; i++) if (clock[i] < clock[who]) who = i;
    let t = clock[who];
    if (t > break0 && t < break0 + 25 * 60_000) t = break0 + 25 * 60_000 + rand() * 5 * 60_000;
    // A trip carries a few orders, each picked in its own tidy order. That is where the waste comes from.
    const orders = 1 + Math.floor(rand() * 3);
    const locs: string[] = [];
    const ids: string[] = [];
    for (let o = 0; o < orders; o++) {
      const id = `SO-${++order}`;
      const n = Math.max(1, Math.round((c.linesPerTrip / 2) * (0.4 + 1.2 * rand())));
      const mine = Array.from({ length: n }, draw).sort();
      if (rand() < 0.25) for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [mine[i], mine[j]] = [mine[j], mine[i]];
      };
      locs.push(...mine);
      ids.push(...mine.map(() => id));
    }
    const at = locs.map((l) => stops[l]);
    const tour: Tour = { id: `T${tours.length + 1}`, picker: `P${who + 1}`, start: 0, end: 0, picks: [], orders: [...new Set(ids)] };
    let prev: Stop = { aisle: c.depot, y: 0 };
    t += 40_000;
    locs.forEach((loc, i) => {
      t += (distance(layout, prev, at[i]) / 1.2) * 1000 + 6000 + rand() * 16_000;
      prev = at[i];
      tour.picks.push(picks.length);
      picks.push({ row: picks.length + 2, t, picker: tour.picker, order: ids[i], tour: tour.id, loc, sku: loc, qty: 1 });
    });
    tour.start = picks[tour.picks[0]].t;
    tour.end = t;
    clock[who] = t + (routeLength(layout, [prev]) / 2 / 1.2) * 1000 + 30_000 + rand() * 60_000;
    const walked = routeLength(layout, at);
    let best = at.map((_, i) => i);
    for (const o of [serpentine(at), nearest(layout, at)]) {
      const p = improve(layout, at, o);
      if (routeLength(layout, at, p) < routeLength(layout, at, best)) best = p;
    }
    tours.push(tour);
    results.push({
      walked,
      sShape: routeLength(layout, at, serpentine(at)),
      sorted: routeLength(layout, at, serpentine(at)),
      best: routeLength(layout, at, best),
      bestOrder: best,
      exact: false,
      method: "local-search",
    });
  }
  const total = (f: (r: TourResult) => number) => results.reduce((s, r) => s + f(r), 0);
  const best = total((r) => r.best);
  return {
    aisleNames,
    input: { layout, stops, picks, tours, params: DEFAULT_PARAMS },
    result: {
      counts: {
        picks: picks.length, tours: tours.length, pickers: c.pickers, orders: order - 1000,
        skus: codes.length, locations: codes.length, days: 1, dropped: 0, spanStart: picks[0].t, spanEnd: picks[picks.length - 1].t,
      },
      metres: { walked: total((r) => r.walked), sShape: total((r) => r.sShape), sorted: total((r) => r.sorted), sortRule: "serpentine", best, batched: best, slotted: best, combined: best, combinedUses: "none" },
      exactShare: 0,
      tours: results,
      batching: { tours: [], available: false, alreadyBatched: true },
      slotting: { swaps: [], curve: [best], stops, exact: true, cut: false },
      pickers: [],
      params: DEFAULT_PARAMS,
      ms: 0,
    },
  };
}

const base: CaseSpec = { seed: 7, aisles: 20, bays: 28, blocks: 1, picks: 5000, pickers: 12, linesPerTrip: 14, hours: 8, depot: 3, letters: true };
export const CASES: Record<string, CaseSpec> = {
  sample: base,
  sixty: { ...base, seed: 3, aisles: 60, bays: 24, blocks: 2, picks: 12_000, pickers: 30, linesPerTrip: 18, depot: 30, letters: false },
  heavy: { ...base, seed: 5, aisles: 40, bays: 30, blocks: 2, picks: 100_000, pickers: 180, linesPerTrip: 15, depot: 0, letters: false },
  small: { ...base, seed: 9, aisles: 6, bays: 40, picks: 260, pickers: 3, linesPerTrip: 6, depot: 5 },
};
