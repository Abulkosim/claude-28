import { describe, expect, it } from "vitest";
import { guessColumns, guessLocationPattern, prepare, readTable } from "./ingest/index";
import { audit } from "./audit";
import { distance } from "./layout";
import { SAMPLE, synthCsv, synthFloor, type SynthOptions } from "./synth";
import { DEFAULT_PARAMS, type FloorParams } from "./types";

const run = (csv: string, floor: FloorParams) => {
  const table = readTable(new TextEncoder().encode(csv), "log.csv");
  const guess = guessColumns(table);
  const pattern = guessLocationPattern(table.rows.map((r) => r[guess.mapping.loc!]));
  return { table, guess, pattern, ...prepare(table, guess.mapping, pattern, floor) };
};

describe("the sample", () => {
  const s = run(SAMPLE.csv(), SAMPLE.floor);

  it("round trips through the reader with nothing lost", () => {
    expect(s.table.headers).toEqual(["picked_at", "picker", "tour_id", "order_no", "location", "sku", "qty"]);
    expect(s.issues).toEqual([]);
    expect(s.doubts).toEqual([]);
    expect(s.floor.unknown).toEqual([]);
    expect(s.pattern).toMatchObject({ roles: ["aisle", "bay", "level"], fit: 1 });
    expect(Object.keys(s.guess.confidence).sort()).toEqual(["loc", "order", "picker", "qty", "sku", "time", "tour"]);
    for (const c of Object.values(s.guess.confidence)) expect(c).toBeGreaterThan(0.8);
    expect([s.picks.length, s.tours.length]).toEqual([4006, 501]);
    expect(s.table.meta.totalRows).toBe(4006);
    expect(s.floor.aisleNames.join("")).toBe("ABCDEFGHIJKLMNOPQRST");
    expect(s.floor.bays).toBe(30);
    expect(s.timeFormat).toBe("year-month-day");
    expect(s.tours.every((t) => t.orders.length <= 3 && t.picks.length <= 42)).toBe(true);
  });

  it("is one day shift with ten people", () => {
    expect(new Set(s.picks.map((p) => p.picker)).size).toBe(10);
    expect(s.tours[0].start).toBeGreaterThanOrEqual(Date.UTC(2026, 9, 13, 6));
    expect(Math.max(...s.tours.map((t) => t.end))).toBeLessThan(Date.UTC(2026, 9, 13, 14));
    expect(new Date(s.tours[0].start).getUTCDay()).toBe(2);
    for (const who of new Set(s.picks.map((p) => p.picker))) {
      const mine = s.tours.filter((t) => t.picker === who);
      const rest = Math.max(...mine.slice(1).map((t, i) => t.start - mine[i].end));
      expect(rest).toBeGreaterThan(25 * 60_000);
    }
  });

  it("wastes about a third of the walk, and carts and slots still add to the better order", () => {
    const { metres } = audit({ layout: s.floor.layout, stops: s.floor.stops, picks: s.picks, tours: s.tours, params: DEFAULT_PARAMS });
    const waste = 1 - metres.best / metres.walked;
    expect(waste).toBeGreaterThan(0.3);
    expect(waste).toBeLessThan(0.35);
    expect(metres.batched).toBeLessThan(metres.best * 0.8);
    expect(metres.slotted).toBeLessThan(metres.best * 0.95);
    expect(metres.combined).toBeLessThan(metres.batched);
  });

  it("people don't all stop at the same minute, and pick 45 to 70 lines an hour", () => {
    const people = [...new Set(s.picks.map((p) => p.picker))].map((who) => s.picks.filter((p) => p.picker === who));
    const ends = people.map((mine) => mine[mine.length - 1].t).sort((a, b) => a - b);
    expect(ends[ends.length - 1] - ends[0]).toBeGreaterThan(45 * 60_000);
    for (const mine of people) {
      const pace = mine.length / ((mine[mine.length - 1].t - mine[0].t) / 3_600_000);
      expect(pace).toBeGreaterThan(45);
      expect(pace).toBeLessThan(70);
    }
  });

  it("quantities get rarer as they grow", () => {
    const n = (q: number) => s.picks.filter((p) => p.qty === q).length;
    expect(n(6)).toBeGreaterThan(50);
    expect(n(1)).toBeGreaterThan(n(2));
    expect(n(6)).toBeGreaterThan(n(7));
  });

  it("has a skewed demand and most trips out of order", () => {
    const n = new Map<string, number>();
    for (const p of s.picks) n.set(p.sku, (n.get(p.sku) ?? 0) + 1);
    const top = [...n.values()].sort((a, b) => b - a).slice(0, Math.floor(n.size / 5));
    expect(top.reduce((a, b) => a + b, 0) / s.picks.length).toBeGreaterThan(0.6);
    const messy = s.tours.filter((t) => t.picks.some((p, i) => i > 0 && s.picks[p].loc < s.picks[t.picks[i - 1]].loc)).length / s.tours.length;
    expect(messy).toBeGreaterThan(0.6);
    expect(messy).toBeLessThan(0.8);
  });

  it("no one moves faster than a person walks", () => {
    for (const t of s.tours) {
      for (let i = 1; i < t.picks.length; i++) {
        const [a, b] = [s.picks[t.picks[i - 1]], s.picks[t.picks[i]]];
        const metres = distance(s.floor.layout, s.floor.stops[a.loc], s.floor.stops[b.loc]);
        expect((b.t - a.t) / 1000).toBeGreaterThan(metres / 1.4);
      }
    }
  });

  it("the same seed gives the same text", () => {
    expect(SAMPLE.csv()).toBe(SAMPLE.csv());
    expect(synthCsv({ seed: 1, orders: 20 })).toBe(synthCsv({ seed: 1, orders: 20 }));
    expect(synthCsv({ seed: 1, orders: 20 })).not.toBe(synthCsv({ seed: 2, orders: 20 }));
  });
});

describe("other shapes", () => {
  const shapes: [string, SynthOptions, number, number][] = [
    ["two blocks", { blocks: 2, orders: 500 }, 20, 3],
    ["three blocks, numbered aisles", { blocks: 3, bays: 36, aisleNames: "numbers", orders: 700 }, 20, 4],
    ["paired racks", { pairedRacks: true, aisles: 8, orders: 500 }, 8, 2],
    ["thirty aisles, A to AD", { aisles: 30, orders: 700 }, 30, 2],
  ];
  for (const [name, o, aisles, cross] of shapes) {
    it(name, () => {
      const r = run(synthCsv(o), synthFloor(o));
      expect(r.issues).toEqual([]);
      expect(r.floor.layout.aisles).toBe(aisles);
      expect(r.floor.layout.crossAisles).toHaveLength(cross);
      expect(r.tours).toHaveLength(o.orders!);
    });
  }

  it("several orders on a trip, with a tour column", () => {
    const r = run(synthCsv({ ordersPerTour: 3, orders: 300 }), synthFloor());
    expect(r.guess.mapping.tour).toBe(2);
    expect(r.tours).toHaveLength(100);
    expect(r.tours.every((t) => t.orders.length === 3)).toBe(true);
  });
});

it("reads and prepares 100,000 rows in under 3 seconds", () => {
  const csv = synthCsv({ orders: 20_500, pickers: 180 });
  const bytes = new TextEncoder().encode(csv);
  const t0 = performance.now();
  const table = readTable(bytes, "big.csv");
  const guess = guessColumns(table);
  const pattern = guessLocationPattern(table.rows.map((r) => r[guess.mapping.loc!]));
  const r = prepare(table, guess.mapping, pattern, synthFloor());
  const ms = performance.now() - t0;
  expect(r.picks.length).toBeGreaterThan(100_000);
  expect(ms).toBeLessThan(3000);
});
