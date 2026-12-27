import { describe, expect, it } from "vitest";
import { audit } from "./audit";
import { routeLength } from "./layout";
import { routeBest } from "./routing/index";
import { DEFAULT_PARAMS, type AuditInput, type AuditParams, type Layout, type Pick, type Progress, type Stop, type Tour } from "./types";

const DAY0 = Date.UTC(2026, 2, 2, 8);
const MIN = 60_000;

/** Small seeded generator (mulberry32), so every run sees the same warehouse. */
function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Shape {
  tours: number;
  picksPerTour: number;
  /** Orders on one recorded tour. */
  ordersPerTour?: number;
  crossAisles?: number[];
  aisles?: number;
  days?: number;
  seed?: number;
  params?: Partial<AuditParams>;
}

function warehouse(o: Shape): AuditInput {
  const rnd = random(o.seed ?? 1);
  const crossAisles = o.crossAisles ?? [0, 30];
  const aisles = o.aisles ?? 12;
  const back = crossAisles[crossAisles.length - 1];
  const layout: Layout = { aisles, aislePitch: 3.4, crossAisles, depotAisle: 0, aisleWidth: 1.6, crossAisleWidth: 2.4 };
  const bays = 24;
  const stops: Record<string, Stop> = {};
  const codes: string[] = [];
  for (let a = 0; a < aisles; a++) {
    for (let b = 0; b < bays; b++) {
      for (const side of ["L", "R"]) {
        const code = `${a + 1}-${b + 1}${side}`;
        stops[code] = { aisle: a, y: ((b + 0.5) / bays) * back };
        codes.push(code);
      }
    }
  }
  // Fast items sit anywhere: a shuffled list, picked from with a strong skew.
  for (let i = codes.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [codes[i], codes[j]] = [codes[j], codes[i]];
  }
  const picks: Pick[] = [];
  const tours: Tour[] = [];
  const days = o.days ?? 2;
  const per = Math.ceil(o.tours / days);
  const perOrder = o.ordersPerTour ?? 1;
  for (let t = 0; t < o.tours; t++) {
    const picker = `P${t % 9}`;
    let time = DAY0 + Math.floor(t / per) * 24 * 60 * MIN + Math.floor(((t % per) / per) * 8 * 60) * MIN;
    const n = 1 + Math.floor(rnd() * (2 * o.picksPerTour - 1));
    const tour: Tour = { id: `T${t}`, picker, start: time, end: time, picks: [], orders: [] };
    for (let k = 0; k < n; k++) {
      const loc = codes[Math.floor(codes.length * rnd() ** 3)];
      const order = `O${t}-${Math.floor(rnd() * perOrder)}`;
      if (!tour.orders.includes(order)) tour.orders.push(order);
      tour.picks.push(picks.length);
      picks.push({ row: picks.length + 2, t: time, picker, order, tour: tour.id, loc, sku: `S${loc}`, qty: 1 });
      tour.end = time;
      time += 40_000;
    }
    tours.push(tour);
  }
  return { layout, stops, picks, tours, params: { ...DEFAULT_PARAMS, ...o.params } };
}

const sum = (v: number[]): number => v.reduce((a, b) => a + b, 0);
const sorted = (v: number[]): number[] => [...v].sort((a, b) => a - b);

function checkInvariants(input: AuditInput): ReturnType<typeof audit> {
  const { layout, picks, tours, stops, params } = input;
  const r = audit(input);
  const m = r.metres;

  // Each trip.
  expect(r.tours).toHaveLength(tours.length);
  r.tours.forEach((t, i) => {
    const at = tours[i].picks.map((p) => stops[picks[p].loc]);
    expect(sorted(t.bestOrder)).toEqual(at.map((_, k) => k));
    expect(t.best).toBeCloseTo(routeLength(layout, at, t.bestOrder), 6);
    expect(t.walked).toBeCloseTo(routeLength(layout, at), 6);
    expect(t.walked).toBeGreaterThanOrEqual(t.best - 1e-6);
    expect(t.sShape).toBeGreaterThanOrEqual(t.best - 1e-6);
  });

  // Totals.
  expect(m.walked).toBeCloseTo(sum(r.tours.map((t) => t.walked)), 6);
  expect(m.sShape).toBeCloseTo(sum(r.tours.map((t) => t.sShape)), 6);
  expect(m.best).toBeCloseTo(sum(r.tours.map((t) => t.best)), 6);
  expect(sum(r.pickers.map((p) => p.walked))).toBeCloseTo(m.walked, 6);
  expect(sum(r.pickers.map((p) => p.best))).toBeCloseTo(m.best, 6);
  expect(sum(r.pickers.map((p) => p.tours))).toBe(tours.length);
  expect(sum(r.pickers.map((p) => p.picks))).toBe(picks.length);
  expect(m.walked).toBeGreaterThanOrEqual(m.best);
  expect(m.sShape).toBeGreaterThanOrEqual(m.best);
  expect(m.batched).toBeLessThanOrEqual(m.best);
  expect(m.slotted).toBeLessThanOrEqual(m.best);
  expect(m.combined).toBeLessThanOrEqual(Math.min(m.batched, m.slotted));

  // Carts: every pick once, real lengths, and the limit holds for any cart that was not recorded that way.
  if (r.batching.tours.length > 0) {
    expect(sorted(r.batching.tours.flatMap((c) => c.picks))).toEqual(picks.map((_, i) => i));
    expect(sum(r.batching.tours.map((c) => c.length))).toBeCloseTo(m.batched, 5);
    const recorded = new Set(tours.map((t) => sorted(t.picks).join()));
    for (const c of r.batching.tours) {
      expect(c.length).toBeCloseTo(routeLength(layout, c.picks.map((p) => stops[picks[p].loc])), 6);
      if (recorded.has(sorted(c.picks).join())) continue;
      expect(c.orders.length).toBeLessThanOrEqual(params.cartOrders);
      const starts = c.orders.map((o) => Math.min(...c.picks.filter((p) => picks[p].order === o).map((p) => picks[p].t)));
      expect(new Set(starts.map((t) => Math.floor((t - r.counts.spanStart) / (params.batchWindowMin * MIN)))).size).toBe(1);
    }
  }

  // Slots.
  const { swaps, curve } = r.slotting;
  expect(curve[0]).toBe(m.best);
  expect(curve[curve.length - 1]).toBe(m.slotted);
  expect(curve).toHaveLength(swaps.length + 1);
  expect(swaps.length).toBeLessThanOrEqual(params.maxSwaps);
  const touched = swaps.flatMap((s) => [s.a, s.b]);
  expect(new Set(touched).size).toBe(touched.length);
  // Replay the swaps by hand: every gain and every point of the curve must come out the same.
  const now = { ...stops };
  swaps.forEach((s, k) => {
    [now[s.a], now[s.b]] = [now[s.b], now[s.a]];
    expect(curve[k + 1]).toBeLessThan(curve[k]);
    expect(curve[k] - curve[k + 1]).toBeCloseTo(s.gain, 5);
    expect(s.aVisits).toBe(picks.filter((p) => p.loc === s.a).length);
    expect(s.bVisits).toBe(picks.filter((p) => p.loc === s.b).length);
  });
  expect(r.slotting.stops).toEqual(now);
  const replayed = sum(tours.map((t) => routeBest(layout, t.picks.map((p) => now[picks[p].loc])).length));
  expect(m.slotted).toBeCloseTo(replayed, 5);
  return r;
}

describe("audit", () => {
  it("one order per trip, one block: every number holds, and every lever finds something", () => {
    const r = checkInvariants(warehouse({ tours: 400, picksPerTour: 6 }));
    expect(r.exactShare).toBe(1);
    expect(r.batching.alreadyBatched).toBe(false);
    expect(r.metres.walked).toBeGreaterThan(r.metres.best);
    expect(r.metres.batched).toBeLessThan(r.metres.best * 0.8);
    expect(r.metres.slotted).toBeLessThan(r.metres.best);
    expect(r.metres.combined).toBeLessThan(r.metres.batched);
    expect(r.counts).toMatchObject({ tours: 400, pickers: 9, orders: 400, days: 2 });
  });

  it("several orders per trip, starting in different windows", () => {
    const r = checkInvariants(warehouse({ tours: 200, picksPerTour: 14, ordersPerTour: 4, params: { batchWindowMin: 10 } }));
    expect(r.batching.alreadyBatched).toBe(true);
  });

  it("trips that already carry more than the cart limit are never made worse", () => {
    checkInvariants(warehouse({ tours: 120, picksPerTour: 12, ordersPerTour: 7, params: { cartOrders: 2 } }));
    const alone = checkInvariants(warehouse({ tours: 120, picksPerTour: 12, ordersPerTour: 3, params: { cartOrders: 1 } }));
    expect(alone.metres.batched).toBeCloseTo(alone.metres.best, 6);
  });

  it("several blocks, short and long trips", () => {
    const short = checkInvariants(warehouse({ tours: 150, picksPerTour: 5, crossAisles: [0, 15, 30] }));
    expect(short.exactShare).toBe(1);
    const long = checkInvariants(warehouse({ tours: 80, picksPerTour: 16, crossAisles: [0, 10, 20, 30], ordersPerTour: 2 }));
    expect(long.exactShare).toBeGreaterThan(0);
    expect(long.exactShare).toBeLessThan(1);
  });

  it("dates without times: hundreds of orders in one window, some trips cut across pools", () => {
    const input = warehouse({ tours: 500, picksPerTour: 5, ordersPerTour: 2, days: 2 });
    for (const p of input.picks) p.t = Math.floor(p.t / 86_400_000) * 86_400_000;
    const r = checkInvariants(input);
    expect(r.metres.batched).toBeLessThan(r.metres.best);
  });

  it("a stop past the back aisle does not make any reported saving untrue", () => {
    const input = warehouse({ tours: 200, picksPerTour: 4 });
    input.stops["12-24L"] = { aisle: 11, y: 45 };
    checkInvariants(input);
  });

  it("no order ids: the cart lever is off and changes nothing", () => {
    const input = warehouse({ tours: 100, picksPerTour: 6 });
    for (const p of input.picks) p.order = "";
    for (const t of input.tours) t.orders = [];
    const r = checkInvariants(input);
    expect(r.batching.tours).toEqual([]);
    expect(r.metres.batched).toBe(r.metres.best);
    expect(r.metres.combined).toBe(r.metres.slotted);
    expect(r.counts.orders).toBe(0);
  });

  it("no swaps allowed", () => {
    const r = checkInvariants(warehouse({ tours: 60, picksPerTour: 6, params: { maxSwaps: 0 } }));
    expect(r.slotting.curve).toEqual([r.metres.best]);
    expect(r.metres.slotted).toBe(r.metres.best);
  });

  it("an empty log", () => {
    const r = audit({ ...warehouse({ tours: 1, picksPerTour: 2 }), picks: [], tours: [] });
    expect(r.metres).toEqual({ walked: 0, sShape: 0, best: 0, batched: 0, slotted: 0, combined: 0 });
    expect(r.slotting.swaps).toEqual([]);
  });

  it("finds the obvious swap and the obvious cart", () => {
    const layout: Layout = { aisles: 3, aislePitch: 5, crossAisles: [0, 20], depotAisle: 0, aisleWidth: 1, crossAisleWidth: 2 };
    const stops = { near: { aisle: 0, y: 1 }, far: { aisle: 2, y: 10 } };
    const picks = Array.from({ length: 4 }, (_, i): Pick => (
      { row: i + 2, t: DAY0 + i * MIN, picker: "Ana", order: `O${i}`, tour: "", loc: "far", sku: "x", qty: 1 }
    ));
    const tours = picks.map((p, i): Tour => ({ id: `${i}`, picker: "Ana", start: p.t, end: p.t, picks: [i], orders: [p.order] }));
    const r = audit({ layout, stops, picks, tours, params: DEFAULT_PARAMS });
    // 10 across, 10 up, and back: 40 m a trip.
    expect(r.metres).toEqual({ walked: 160, sShape: 160, best: 160, batched: 40, slotted: 8, combined: 2 });
    expect(r.slotting.swaps).toEqual([{ a: "far", b: "near", aVisits: 4, bVisits: 0, gain: 152 }]);
    expect(r.batching.tours[0].orders).toEqual(["O0", "O1", "O2", "O3"]);
  });

  it("gives the same answer twice, and leaves its input alone", () => {
    const input = warehouse({ tours: 200, picksPerTour: 9, ordersPerTour: 2, crossAisles: [0, 15, 30] });
    const before = structuredClone(input);
    const { ms: _a, ...first } = audit(input);
    const { ms: _b, ...second } = audit(input);
    expect(second).toEqual(first);
    expect(input).toEqual(before);
  });

  it("reports progress through every stage without flooding", () => {
    const seen: Progress[] = [];
    audit(warehouse({ tours: 3000, picksPerTour: 5 }), (p) => seen.push(p));
    expect([...new Set(seen.map((p) => p.stage))]).toEqual(["routes", "batching", "slotting", "combined"]);
    expect(seen.length).toBeLessThan(220);
    for (const stage of ["routes", "batching", "slotting", "combined"]) {
      const last = seen.filter((p) => p.stage === stage).at(-1)!;
      expect(last.done).toBe(last.total);
    }
  });

  it("names the row when a location has no place", () => {
    const input = warehouse({ tours: 2, picksPerTour: 2 });
    input.picks[0].loc = "nowhere";
    expect(() => audit(input)).toThrow(/Row 2: location "nowhere"/);
  });

  it("audits 15,000 trips, about 100,000 picks, in under 8 seconds", () => {
    const input = warehouse({ tours: 15_000, picksPerTour: 7, aisles: 20, days: 10 });
    expect(input.picks.length).toBeGreaterThan(95_000);
    const r = audit(input);
    expect(r.ms).toBeLessThan(8000);
  });
});
