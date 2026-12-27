import { describe, expect, it } from "vitest";
import { audit } from "./audit";
import { routeLength } from "./layout";
import { heldKarp } from "./routing/heldKarp";
import { measureBest, routeBest } from "./routing/index";
import { slot } from "./slotting";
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
    expect(t.sorted).toBeGreaterThanOrEqual(t.best - 1e-6);
  });

  // Totals.
  expect(m.walked).toBeCloseTo(sum(r.tours.map((t) => t.walked)), 6);
  expect(m.sShape).toBeCloseTo(sum(r.tours.map((t) => t.sShape)), 6);
  expect(m.sorted).toBeCloseTo(sum(r.tours.map((t) => t.sorted)), 6);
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
    const orderStart = new Map<string, number>();
    for (const p of picks) orderStart.set(p.order, Math.min(p.t, orderStart.get(p.order) ?? Infinity));
    const recorded = new Set(tours.map((t) => sorted(t.picks).join()));
    for (const c of r.batching.tours) {
      expect(c.length).toBeCloseTo(routeLength(layout, c.picks.map((p) => stops[picks[p].loc])), 6);
      if (recorded.has(sorted(c.picks).join())) continue;
      expect(c.orders.length).toBeLessThanOrEqual(params.cartOrders);
      expect(c.picks.every((p) => picks[p].order !== "")).toBe(true);
      // All its orders start within the window of the first of them.
      const starts = c.orders.map((o) => orderStart.get(o)!);
      expect(Math.max(...starts) - Math.min(...starts)).toBeLessThanOrEqual(params.batchWindowMin * MIN);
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
  // Replay the swaps by hand. Where trips can be proven, every gain must come out the same.
  const now = { ...stops };
  const proven = (): number => sum(tours.map((t) => measureBest(layout, t.picks.map((p) => now[picks[p].loc])).length));
  let before = proven();
  swaps.forEach((s, k) => {
    [now[s.a], now[s.b]] = [now[s.b], now[s.a]];
    expect(curve[k + 1]).toBeLessThan(curve[k]);
    expect(curve[k] - curve[k + 1]).toBeCloseTo(s.gain, 5);
    expect(s.aVisits).toBe(picks.filter((p) => p.loc === s.a).length);
    expect(s.bVisits).toBe(picks.filter((p) => p.loc === s.b).length);
    if (!r.slotting.exact) return;
    const after = proven();
    expect(s.gain).toBeCloseTo(before - after, 5);
    before = after;
  });
  expect(r.slotting.stops).toEqual(now);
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
    expect(r.metres).toEqual({ walked: 0, sShape: 0, sorted: 0, sortRule: "aisle-bay", best: 0, batched: 0, slotted: 0, combined: 0, combinedUses: "none" });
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
    expect(r.metres).toEqual({ walked: 160, sShape: 160, sorted: 160, sortRule: "aisle-bay", best: 160, batched: 40, slotted: 8, combined: 2, combinedUses: "carts+slots" });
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

  it("audits 15,000 trips, about 100,000 picks, in under 8 seconds", () => {
    const input = warehouse({ tours: 15_000, picksPerTour: 7, aisles: 20, days: 10 });
    expect(input.picks.length).toBeGreaterThan(95_000);
    const r = audit(input);
    expect(r.ms).toBeLessThan(8000);
  });

  it("audits 200,000 picks in one trip, or 100,000 on two blocks, in seconds", () => {
    const whole = warehouse({ tours: 1, picksPerTour: 2 });
    const codes = Object.keys(whole.stops);
    whole.picks = Array.from({ length: 200_000 }, (_, i) => ({ ...whole.picks[0], t: DAY0 + i, loc: codes[(i * 7919) % codes.length] }));
    whole.tours = [{ ...whole.tours[0], picks: whole.picks.map((_, i) => i) }];
    expect(audit(whole).ms).toBeLessThan(5000);
    const blocks = audit(warehouse({ tours: 8_000, picksPerTour: 12, aisles: 20, days: 10, crossAisles: [0, 15, 30] }));
    expect(blocks.slotting.swaps).toHaveLength(40);
    expect(blocks.ms).toBeLessThan(15_000);
  }, 60_000);
});

const floor = (crossAisles = [0, 30], aisles = 10): Layout => ({ aisles, aislePitch: 3.4, crossAisles, depotAisle: 0, aisleWidth: 1.6, crossAisleWidth: 2.4 });

/** A log written out by hand: each trip is its picks as [minute, order, aisle, y]. */
function log(trips: [number, string, number, number][][], params: Partial<AuditParams> = {}, layout = floor()): AuditInput {
  const stops: Record<string, Stop> = {};
  const picks: Pick[] = [];
  const tours = trips.map((trip, i): Tour => {
    const at = trip.map(([min, order, aisle, y]) => {
      const loc = `${aisle}-${y}`;
      stops[loc] = { aisle, y };
      return picks.push({ row: picks.length + 2, t: DAY0 + min * MIN, picker: "Ana", order, tour: `${i}`, loc, sku: loc, qty: 1 }) - 1;
    });
    return { id: `${i}`, picker: "Ana", start: picks[at[0]].t, end: picks[at.at(-1)!].t, picks: at, orders: [...new Set(trip.map((p) => p[1]).filter(Boolean))] };
  });
  return { layout, stops, picks, tours, params: { ...DEFAULT_PARAMS, ...params } };
}
const cartsOf = (input: AuditInput): string[][] => checkInvariants(input).batching.tours.map((c) => [...c.orders].sort());

describe("working days", () => {
  /** One pick every 10 minutes for some hours, from an hour of the first day. */
  const shifts = (...parts: [from: number, hours: number][]) =>
    log(parts.flatMap(([from, hours]) => Array.from({ length: hours * 6 + 1 }, (_, k): [number, string, number, number][] => [[(from - 8) * 60 + k * 10, `${from}:${k}`, k % 10, 5]])), { maxSwaps: 0 });
  it.each([
    ["one day shift", [[6, 8]], 1],
    ["one night shift, over midnight", [[22, 8]], 1],
    ["four day shifts", [[6, 8], [30, 8], [54, 8], [78, 8]], 4],
    ["three night shifts", [[22, 8], [46, 8], [70, 8]], 3],
    ["four days around the clock", [[0, 96]], 4],
    ["a long lunch is still the same day", [[6, 4], [13, 4]], 1],
    ["five night shifts", [[22, 8], [46, 8], [70, 8], [94, 8], [118, 8]], 5],
    ["a split day, five hours apart", [[6, 4], [15, 4]], 1],
    ["three split days", [[6, 4], [15, 4], [30, 4], [39, 4], [54, 4], [63, 4]], 3],
    ["two shifts back to back", [[6, 8], [14, 8]], 1],
    ["round the clock, and the last trip ends ten minutes late", [[6, 24 + 1 / 6]], 1],
    ["Monday morning to Saturday morning in three shifts, eight minutes over", [[6, 120 + 1 / 6]], 5],
    ["a week around the clock", [[0, 168]], 7],
    ["a week around the clock, and one shift after the weekend", [[0, 120], [174, 8]], 6],
  ] as [string, [number, number][], number][])("%s", (_, parts, days) => {
    expect(audit(shifts(...parts)).counts.days).toBe(days);
  });
});

describe("sorting the pick list by one fixed rule", () => {
  /** The same log with every trip's picks put in some order. */
  const reordered = (input: AuditInput, key: (s: Stop) => [number, number]): AuditInput => ({
    ...input,
    tours: input.tours.map((t) => ({
      ...t,
      picks: [...t.picks].sort((p, q) => {
        const a = key(input.stops[input.picks[p].loc]);
        const b = key(input.stops[input.picks[q].loc]);
        return a[0] - b[0] || a[1] - b[1];
      }),
    })),
  });
  const rules = {
    "aisle-bay": (): ((s: Stop) => [number, number]) => (s) => [s.aisle, s.y],
    /** Aisle numbers from the door's side: up the first, down the second. */
    serpentine: (l: Layout): ((s: Stop) => [number, number]) => (s) => {
      const k = 2 * l.depotAisle > l.aisles - 1 ? l.aisles - 1 - s.aisle : s.aisle;
      return [k, k % 2 ? -s.y : s.y];
    },
  };
  const floors: [string, Partial<Shape>, number][] = [
    ["one block", {}, 0],
    ["one block, the door on the right", {}, 11],
    ["one block, the door near the right", {}, 7],
    ["two blocks", { crossAisles: [0, 15, 30] }, 0],
    ["three blocks", { crossAisles: [0, 10, 20, 30] }, 4],
  ];

  it.each(floors)("is the better of the two rules, walked as sorted: %s", (_, shape, depotAisle) => {
    const seen = new Set<string>();
    for (const picksPerTour of [2, 4, 12, 40]) {
      const input = warehouse({ tours: 40, picksPerTour, ...shape, params: { maxSwaps: 0 } });
      input.layout.depotAisle = depotAisle;
      const plain = audit(reordered(input, rules["aisle-bay"]())).tours.map((t) => t.walked);
      const serpentine = audit(reordered(input, rules.serpentine(input.layout))).tours.map((t) => t.walked);
      const { metres, tours } = checkInvariants(input);
      expect(metres.sorted).toBeCloseTo(Math.min(sum(plain), sum(serpentine)), 6);
      // The same total added up in another order can differ in the last digit.
      const better = sum(plain) <= sum(serpentine) + 1e-6 ? plain : serpentine;
      expect(metres.sortRule).toBe(better === plain ? "aisle-bay" : "serpentine");
      tours.forEach((t, i) => expect(t.sorted).toBeCloseTo(better[i], 6));
      seen.add(metres.sortRule);
    }
    expect(seen).toContain("serpentine");
  });

  it("a list that is sorted already gains nothing from sorting, although an S-shape walk would be shorter", () => {
    const input = reordered(warehouse({ tours: 60, picksPerTour: 3 }), rules["aisle-bay"]());
    const { metres } = audit(input);
    expect(metres.sortRule).toBe("aisle-bay");
    expect(metres.sorted).toBe(metres.walked);
    expect(metres.sShape).toBeLessThan(metres.walked);
  });

  it("can be longer than what was walked, and says so", () => {
    // Up the first aisle, down the third. A fixed rule takes both the same way.
    const { metres } = audit(log([[[0, "a", 0, 2], [1, "a", 0, 28], [2, "a", 2, 28], [3, "a", 2, 2]]], { maxSwaps: 0 }, floor([0, 30], 3)));
    expect(metres.walked).toBe(metres.best);
    expect(metres.sorted).toBeGreaterThan(metres.walked);
  });

  it("leaves out dropped picks", () => {
    const input = warehouse({ tours: 30, picksPerTour: 6 });
    const without = structuredClone(input);
    without.picks[3].t = NaN;
    const tours = input.tours.map((t) => ({ ...t, picks: t.picks.filter((p) => p !== 3) }));
    expect(audit(without).metres.sorted).toBe(audit({ ...input, tours }).metres.sorted);
  });
});

describe("a swap search that ran out of budget", () => {
  const input = warehouse({ tours: 200, picksPerTour: 8, crossAisles: [0, 15, 30] });
  const search = (more: { maxSwaps?: number; budget?: number }) =>
    slot({ ...input, stops: new Map(Object.entries(input.stops)), best: audit({ ...input, params: { ...input.params, maxSwaps: 0 } }).tours.map((t) => t.best), maxSwaps: 40, ...more });

  it("says so", () => {
    const short = search({ budget: 200_000 });
    const full = search({});
    expect(short.swaps.length).toBeLessThan(full.swaps.length);
    expect(short.cut).toBe(true);
    expect(search({ budget: 0 })).toMatchObject({ swaps: [], cut: true });
  });

  it("says nothing when it finished, or when the list is full", () => {
    // More swaps asked for than there are worth making.
    const all = search({ maxSwaps: 400 });
    expect(all.swaps.length).toBeLessThan(400);
    expect(all.cut).toBe(false);
    expect(search({ maxSwaps: 0 })).toMatchObject({ swaps: [], cut: false });
    const one = search({ maxSwaps: 1, budget: 3_000_000 });
    expect(one.swaps).toHaveLength(1);
    expect(one.cut).toBe(false);
    expect(audit(input).slotting.cut).toBe(false);
  });
});

describe("which orders can share a cart", () => {
  it("orders a minute apart, wherever the half hour falls", () => {
    // Fixed half-hour buckets from the first pick put these in different ones.
    const r = cartsOf(log([[[0, "z", 1, 5]], [[29.5, "a", 9, 28]], [[30.5, "b", 9, 28]]], { cartOrders: 2 }));
    expect(r).toContainEqual(["a", "b"]);
  });

  it("the window runs from the first order on the cart, and does not creep", () => {
    const r = cartsOf(log([0, 20, 40, 60].map((min, i) => [[min, "abcd"[i], 9, 28]])));
    for (const cart of r) expect(cart.length).toBeLessThanOrEqual(2);
    expect(r).toHaveLength(2);
  });

  it("an order that began an hour earlier on another trip has started then", () => {
    const input = log([[[0, "old", 9, 28]], [[60, "old", 9, 28]], [[61, "new", 9, 28]]], { batchWindowMin: 5 });
    for (const cart of cartsOf(input)) expect(cart).not.toEqual(["new", "old"]);
  });

  it("order numbers used again the next day don't put two days on one cart", () => {
    const day = 24 * 60;
    const r = audit(log([[[0, "1", 9, 28]], [[1, "2", 9, 28]], [[day, "1", 9, 28]], [[day + 1, "2", 9, 28]]]));
    for (const c of r.batching.tours) {
      const times = c.picks.map((p) => p >> 1);
      expect(new Set(times).size).toBe(1);
    }
  });

  it("a crowded hour, cut into pools: every rule still holds", () => {
    const input = warehouse({ tours: 900, picksPerTour: 3, days: 1, params: { batchWindowMin: 60 } });
    input.picks.forEach((p) => (p.t = DAY0 + (p.t - DAY0) / 8));
    checkInvariants(input);
  });
});

describe("carts and missing ids", () => {
  const trips = (blank: (k: number) => boolean) =>
    log(Array.from({ length: 40 }, (_, k): [number, string, number, number][] => [[k / 4, blank(k) ? "" : `o${k}`, 3 + (k % 7), 9], [k / 4, blank(k) ? "" : `o${k}`, k % 9, 21]]));

  it("one stray order id does not switch carts on", () => {
    const r = checkInvariants(trips((k) => k > 0));
    expect(r.batching).toMatchObject({ available: false, reason: "no-orders", tours: [] });
    expect(r.metres.batched).toBe(r.metres.best);
  });

  it("with half of the picks named carts work, and the nameless trips stay as they were", () => {
    const input = trips((k) => k % 2 === 1);
    const r = checkInvariants(input);
    expect(r.batching.available).toBe(true);
    expect(r.batching.reason).toBeUndefined();
    for (const [t, tour] of input.tours.entries()) {
      if (t % 2 === 0) continue;
      const cart = r.batching.tours.find((c) => c.picks.includes(tour.picks[0]))!;
      expect(sorted(cart.picks)).toEqual(tour.picks);
      expect(cart.length).toBeCloseTo(r.tours[t].best, 9);
    }
  });

  it("without a clock there are no carts and one day, and nothing else changes", () => {
    const input = warehouse({ tours: 120, picksPerTour: 5, days: 3 });
    const clock = audit(input);
    const none = audit({ ...input, noClock: true });
    expect(none.batching).toEqual({ available: false, reason: "no-clock", tours: [], alreadyBatched: false });
    expect(none.counts).toEqual({ ...clock.counts, days: 1 });
    expect(none.tours).toEqual(clock.tours);
    expect(none.slotting).toEqual(clock.slotting);
    expect(none.metres).toEqual({ ...clock.metres, batched: clock.metres.best, combined: clock.metres.slotted, combinedUses: "slots" });
  });
});

describe("swap gains on several blocks", () => {
  /** Twelve stops can be proven by Held-Karp and fourteen by the sweep. */
  const long = (crossAisles: number[], picksPerTour: number, seed: number) => warehouse({ tours: 12, picksPerTour, crossAisles, aisles: 10, seed, params: { maxSwaps: 20 } });

  it("are real savings, not luckier routes", () => {
    let claimed = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const input = long([0, 20, 40], 14, seed);
      const r = checkInvariants(input);
      expect(r.slotting.exact).toBe(true);
      expect(r.exactShare).toBeLessThan(1);
      claimed += r.metres.best - r.metres.slotted;
    }
    expect(claimed).toBeGreaterThan(0);
  });

  it("checked against Held-Karp alone, on trips of up to 12 stops", () => {
    const input = long([0, 10, 20, 30, 40], 6, 3);
    const at = { ...input.stops };
    const total = (): number => sum(input.tours.map((t) => heldKarp(input.layout, t.picks.map((p) => at[input.picks[p].loc])).length));
    const r = audit(input);
    expect(r.metres.best).toBeCloseTo(total(), 6);
    let before = total();
    for (const s of r.slotting.swaps) {
      [at[s.a], at[s.b]] = [at[s.b], at[s.a]];
      const after = total();
      expect(s.gain).toBeCloseTo(before - after, 6);
      before = after;
    }
  });

  it("say so when they are estimates", () => {
    const r = checkInvariants(long([0, 6, 12, 18, 24, 30], 16, 1));
    expect(r.slotting.exact).toBe(false);
    expect(r.slotting.swaps.length).toBeGreaterThan(0);
  });
});

describe("bad values", () => {
  const base = () => log([[[0, "a", 1, 5], [1, "a", 3, 9]], [[2, "b", 2, 5], [3, "b", 4, 20]]]);

  it("settings that are not numbers fall back to the defaults", () => {
    const usual = audit(base());
    for (const bad of [NaN, Infinity]) {
      const r = audit({ ...base(), params: { cartOrders: bad, batchWindowMin: bad, maxSwaps: bad } });
      expect({ ...r, ms: 0 }).toEqual({ ...usual, ms: 0 });
      expect(r.params).toEqual(DEFAULT_PARAMS);
    }
  });

  it.each([
    ["no time", (i: AuditInput) => (i.picks[1].t = NaN)],
    ["a location that is not on the floor", (i: AuditInput) => (i.picks[1].loc = "nowhere")],
    ["a location called constructor", (i: AuditInput) => (i.picks[1].loc = "constructor")],
    ["a place without a number", (i: AuditInput) => (i.stops[i.picks[1].loc] = { aisle: 3, y: NaN })],
  ] as [string, (i: AuditInput) => void][])("a pick with %s is left out and counted", (_, spoil) => {
    const input = base();
    spoil(input);
    const r = audit(input);
    expect(r.counts).toMatchObject({ picks: 3, dropped: 1, tours: 2 });
    // Positions and indices are still those of the input.
    expect(r.tours[0].bestOrder).toEqual([0]);
    expect(sorted(r.batching.tours.flatMap((c) => c.picks))).toEqual([0, 2, 3]);
    const without = log([[[0, "a", 1, 5]], [[2, "b", 2, 5], [3, "b", 4, 20]]]);
    expect(r.metres).toEqual({ ...audit(without).metres, slotted: r.metres.slotted, combined: r.metres.combined });
    for (const m of [r.metres.slotted, r.metres.combined]) expect(m).toBeGreaterThan(0);
  });

  it("a real location called constructor or __proto__ is a location", () => {
    const input = base();
    const place = input.stops[input.picks[1].loc];
    for (const name of ["constructor", "__proto__"]) {
      const named = base();
      named.stops = Object.fromEntries([...Object.entries(input.stops), [name, place]]);
      named.picks[1].loc = name;
      const r = audit(named);
      expect(r.counts.dropped).toBe(0);
      expect(r.metres.walked).toBe(audit(input).metres.walked);
    }
  });
});

describe("what 'all together' is made of", () => {
  it("names the swaps only when they are in it", () => {
    let alone = 0;
    let both = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const rnd = random(seed);
      // Either all twelve orders fit on one cart, or three do.
      const input = log(
        Array.from({ length: 12 }, (_, k) => Array.from({ length: 3 }, (): [number, string, number, number] => [k, `o${k}`, Math.floor(rnd() * 5), 1 + Math.floor(rnd() * 18)])),
        { cartOrders: seed % 2 ? 12 : 3 },
        floor([0, 20], 5),
      );
      const { metres: m, slotting } = checkInvariants(input);
      if (m.combinedUses === "carts") {
        expect(m.combined).toBe(m.batched);
        if (slotting.swaps.length > 0) alone++;
      } else {
        expect(m.combinedUses).toBe("carts+slots");
        expect(m.combined).toBeLessThan(Math.min(m.batched, m.slotted));
        both++;
      }
    }
    // Swaps are chosen for the recorded trips, so with everything on one cart they often don't help.
    expect(alone).toBeGreaterThan(0);
    expect(both).toBeGreaterThan(0);
  });
});

describe("counting again after a setting changed", () => {
  const input = warehouse({ tours: 300, picksPerTour: 6, ordersPerTour: 2, crossAisles: [0, 15, 30] });
  const first = audit(input);
  it.each([
    ["the cart limit", { cartOrders: 2 }, ["routes", "batching", "combined"]],
    ["the cart window", { batchWindowMin: 5 }, ["routes", "batching", "combined"]],
    ["the number of swaps", { maxSwaps: 5 }, ["routes", "slotting", "combined"]],
    ["nothing", {}, ["routes"]],
  ] as [string, Partial<AuditParams>, string[]][])("%s: the same answer as from scratch, and only the stages it touches", (_, change, stages) => {
    const next = { ...input, params: { ...input.params, ...change } };
    const seen = new Set<string>();
    const again = audit(next, (p) => seen.add(p.stage), first);
    expect({ ...again, ms: 0 }).toEqual({ ...audit(next), ms: 0 });
    expect([...seen]).toEqual(stages);
  });

  it("a result of another log is not used", () => {
    const other = warehouse({ tours: 200, picksPerTour: 6 });
    expect({ ...audit(other, undefined, first), ms: 0 }).toEqual({ ...audit(other), ms: 0 });
  });
});
