import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { floorSize } from "../layout";
import { DEFAULT_FLOOR, type FloorBuild, type FloorParams, type LocationPattern, type Pick, type TokenRole } from "../types";
import { buildFloor, buildTours, guessLocationPattern } from "./index";
import { naturalCompare } from "./floor";

const picksAt = (locs: string[]): Pick[] => locs.map((loc, i) => ({ row: i + 2, t: i * 1000, picker: "", order: "", tour: "", loc, sku: "", qty: 1 }));
const abl: LocationPattern = { split: { mode: "sep" }, roles: ["aisle", "bay", "level"], fit: 1, examples: [] };
const build = (locs: string[], params: Partial<FloorParams> = {}, pattern = abl) => buildFloor(picksAt(locs), pattern, { ...DEFAULT_FLOOR, ...params });
const grid = (aisles: string[], bays: number) => aisles.flatMap((a) => Array.from({ length: bays }, (_, b) => `${a}-${b + 1}-1`));

const inside = (f: FloorBuild) => {
  const ys = f.layout.crossAisles;
  expect(ys[0]).toBe(0);
  for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThan(ys[i - 1]);
  for (const s of Object.values(f.stops)) {
    expect(s.y).toBeGreaterThan(0);
    expect(s.y).toBeLessThan(ys[ys.length - 1]);
    for (const y of ys) expect(Math.abs(s.y - y)).toBeGreaterThan(0.01);
    expect(s.aisle).toBeGreaterThanOrEqual(0);
    expect(s.aisle).toBeLessThan(f.layout.aisles);
  }
};

describe("buildFloor", () => {
  it("one block: positions, back cross aisle, names", () => {
    const f = build(grid(["B", "A"], 10));
    expect(f.aisleNames).toEqual(["A", "B"]);
    expect(f.bays).toBe(10);
    expect(f.layout.crossAisles).toEqual([0, 14.4]);
    expect(f.stops["A-1-1"]).toEqual({ aisle: 0, y: 1.2 + 0.6 });
    expect(f.stops["B-10-1"].aisle).toBe(1);
    expect(f.stops["B-10-1"].y).toBeCloseTo(1.2 + 9.5 * 1.2);
    expect(floorSize(f.layout).w).toBeCloseTo(3.4);
    inside(f);
  });

  it("missing bays leave room, and the lowest bay is the first position", () => {
    const f = build(["A-11-1", "A-15-1"]);
    expect(f.bays).toBe(5);
    expect(f.stops["A-15-1"].y - f.stops["A-11-1"].y).toBeCloseTo(4.8);
  });

  it("paired racks share a walking aisle", () => {
    const f = build(grid(["A", "B", "C", "D", "E"], 3), { pairedRacks: true });
    expect(f.layout.aisles).toBe(3);
    expect(f.aisleNames).toEqual(["A/B", "C/D", "E"]);
    expect(["A", "B", "C", "D", "E"].map((a) => f.stops[`${a}-1-1`].aisle)).toEqual([0, 0, 1, 1, 2]);
    inside(f);
  });

  it("odd faces even", () => {
    const f = build(grid(["A"], 9), { oddEvenFacing: true });
    expect(f.bays).toBe(5);
    expect(f.stops["A-1-1"]).toEqual(f.stops["A-2-1"]);
    expect(f.stops["A-3-1"]).toEqual(f.stops["A-4-1"]);
    expect(f.stops["A-3-1"].y).toBeGreaterThan(f.stops["A-2-1"].y);
    // Still 3 facing 4 when the log starts at bay 2.
    const g = build(["A-2-1", "A-3-1", "A-4-1"], { oddEvenFacing: true });
    expect(g.stops["A-3-1"]).toEqual(g.stops["A-4-1"]);
    expect(g.stops["A-2-1"]).not.toEqual(g.stops["A-3-1"]);
  });

  it("middle cross aisles", () => {
    const f = build(grid(["A", "B"], 30), { crossEvery: 10 });
    expect(f.layout.crossAisles).toHaveLength(4);
    f.layout.crossAisles.forEach((y, i) => expect(y).toBeCloseTo([0, 14.4, 28.8, 43.2][i]));
    // Halfway between bay 10 and bay 11
    expect((f.stops["A-10-1"].y + f.stops["A-11-1"].y) / 2).toBeCloseTo(f.layout.crossAisles[1]);
    inside(f);
    expect(build(grid(["A"], 10), { crossEvery: 10 }).layout.crossAisles).toHaveLength(2);
  });

  it("door spots", () => {
    const at = (depot: FloorParams["depot"]) => build(grid(["A", "B", "C", "D"], 2), { depot }).layout.depotAisle;
    expect([at("left"), at("middle"), at("right"), at(2), at(99), at(-1)]).toEqual([0, 1, 3, 2, 3, 0]);
  });

  it("natural order of aisles", () => {
    expect(["AA", "10", "B", "2", "Z", "A"].sort(naturalCompare)).toEqual(["2", "10", "A", "B", "Z", "AA"]);
    expect(["A10", "A2", "B1", "A"].sort(naturalCompare)).toEqual(["A", "A2", "A10", "B1"]);
  });

  it("zones keep their aisles apart", () => {
    const p: LocationPattern = { ...abl, roles: ["zone", "aisle", "bay", "level"] };
    expect(build(["Z2-A-1-1", "Z1-B-1-1", "Z1-A-1-1", "Z1-A-2-1"], {}, p).aisleNames).toEqual(["Z1-A", "Z1-B", "Z2-A"]);
  });

  it("codes that don't fit are listed, most frequent first", () => {
    const f = build([...grid(["A"], 3), "DOCK", "X", "DOCK", "Y"]);
    expect(f.unknown).toEqual([{ code: "DOCK", count: 2 }, { code: "X", count: 1 }, { code: "Y", count: 1 }]);
    expect(f.stops.DOCK).toBeUndefined();
  });

  it("a made-up place such as A-999-1 does not stretch the floor", () => {
    const f = build([...grid(["A", "B", "C", "D"], 30), "A-999-1"]);
    expect(f.bays).toBe(30);
    expect(f.unknown).toEqual([{ code: "A-999-1", count: 1 }]);
    // Bays numbered 1..20 and 101..120 are both real.
    expect(build([...grid(["A"], 20), ...grid(["A"], 20).map((c) => c.replace(/-(\d+)-/, (_, b) => `-${100 + Number(b)}-`))]).unknown).toEqual([]);
  });

  it("the same aisle written two ways is one aisle", () => {
    expect(build(["a-1-1", "A-2-1"]).aisleNames).toEqual(["A"]);
    expect(build(["3-1-1", "03-2-1", "10-1-1"]).aisleNames).toEqual(["03", "10"]);
    // А typed in Cyrillic beside Latin A and B
    expect(build(["\u0410-1-1", "A-2-1", "B-1-1"]).aisleNames).toEqual(["A", "B"]);
    // An alphabet of its own keeps its own order
    expect(build(["А-1-1", "Б-1-1", "В-1-1", "Г-1-1"]).aisleNames).toEqual(["А", "Б", "В", "Г"]);
  });

  it("letters as bays, and an empty log", () => {
    const f = build(["1-A-1", "1-C-1"]);
    expect(f.stops["1-C-1"].y - f.stops["1-A-1"].y).toBeCloseTo(2.4);
    const e = build([]);
    expect(e.layout.aisles).toBe(1);
    expect(e.stops).toEqual({});
  });

  it("property: every stop is strictly inside, for any role assignment and any numbers", async () => {
    const roles = fc.constantFrom<TokenRole[]>(["aisle", "bay", "level"], ["bay", "aisle", "slot"], ["zone", "aisle", "bay"], ["aisle", "ignore", "bay"], ["aisle", "aisle", "bay"], ["level", "bay", "aisle"]);
    await fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: 1, max: 30 }), fc.integer({ min: 0, max: 80 }), fc.integer({ min: 1, max: 9 })), { minLength: 1, maxLength: 60 }),
        roles,
        fc.record({
          bayLength: fc.double({ min: 0.3, max: 5, noNaN: true }),
          crossAisleWidth: fc.double({ min: 0, max: 6, noNaN: true }),
          oddEvenFacing: fc.boolean(),
          pairedRacks: fc.boolean(),
          crossEvery: fc.option(fc.integer({ min: 1, max: 40 })),
          depot: fc.oneof(fc.integer({ min: -2, max: 50 }), fc.constantFrom("left" as const, "middle" as const, "right" as const)),
        }),
        (codes, r, params) => {
          const f = build(codes.map((c) => c.join("-")), params, { ...abl, roles: r });
          inside(f);
          expect(f.unknown).toEqual([]);
          expect(f.aisleNames).toHaveLength(f.layout.aisles);
          expect(f.layout.depotAisle).toBeGreaterThanOrEqual(0);
          expect(f.layout.depotAisle).toBeLessThan(f.layout.aisles);
        },
      ),
      { numRuns: 500 },
    );
  });

  it("works with a guessed fixed-width pattern", () => {
    const locs = ["A", "B"].flatMap((a) => Array.from({ length: 40 }, (_, i) => `${a}${String((i % 20) + 1).padStart(2, "0")}0${(i % 2) + 1}`));
    const f = build(locs, {}, guessLocationPattern(locs));
    expect([f.aisleNames, f.bays]).toEqual([["A", "B"], 20]);
  });
});

describe("buildTours", () => {
  const min = 60_000;
  const pick = (m: number, picker: string, order = "", tour = "", row = 0): Pick => ({ row, t: m * min, picker, order, tour, loc: "A-1-1", sku: "", qty: 1 });
  const view = (ps: Pick[], gapMin?: number) => buildTours(ps, gapMin ? { gapMin } : undefined).map((t) => [t.picker, t.picks, t.orders]);

  it("by tour id, for each picker, with several orders", () => {
    const ps = [pick(1, "a", "o1", "T1"), pick(2, "b", "o2", "T1"), pick(0, "a", "o3", "T1"), pick(30, "a", "o1", "T1"), pick(31, "a", "o4", "T2")];
    expect(view(ps)).toEqual([["a", [2, 0, 3], ["o3", "o1"]], ["b", [1], ["o2"]], ["a", [4], ["o4"]]]);
  });

  it("a cart number used again the next day is a new trip", () => {
    expect(view([pick(0, "a", "", "cart 1"), pick(1, "a", "", "cart 1"), pick(1440, "a", "", "cart 1")])).toHaveLength(2);
  });

  it("by order id, and again after a long gap", () => {
    const ps = [pick(0, "a", "o1"), pick(1, "a", "o1"), pick(2, "a", "o2"), pick(40, "a", "o1"), pick(1, "b", "o1")];
    expect(view(ps)).toEqual([["a", [0, 1], ["o1"]], ["b", [4], ["o1"]], ["a", [2], ["o2"]], ["a", [3], ["o1"]]]);
  });

  it("by gaps when there are no ids", () => {
    const ps = [pick(0, "a"), pick(4, "a"), pick(9, "a"), pick(15, "a"), pick(16, "a")];
    expect(view(ps)).toEqual([["a", [0, 1, 2], []], ["a", [3, 4], []]]);
    expect(view(ps, 10)).toHaveLength(1);
  });

  it("rows without an id don't fall into one endless trip", () => {
    expect(view([pick(0, "a", "", "T1"), pick(20, "a"), pick(60, "a"), pick(81, "a", "", "T2")])).toHaveLength(4);
    // Close to a trip, they belong to it.
    expect(view([pick(0, "a", "", "T1"), pick(1, "a"), pick(60, "a"), pick(61, "a", "", "T2")]).map((t) => t[1])).toEqual([[0, 1], [2, 3]]);
  });

  it("breaks ties by file row and gives every trip its own id", () => {
    const ps = [pick(0, "a", "o", "", 9), pick(0, "a", "o", "", 3), pick(600, "a", "o", "", 10), pick(1200, "a", "o", "", 11), pick(1300, "a", "o #2", "", 12)];
    const tours = buildTours(ps);
    expect(tours[0].picks).toEqual([1, 0]);
    expect(new Set(tours.map((t) => t.id)).size).toBe(tours.length);
    for (let i = 1; i < tours.length; i++) expect(tours[i].start).toBeGreaterThanOrEqual(tours[i - 1].start);
    expect(buildTours([])).toEqual([]);
  });
});
