// fc.assert returns a promise since fast-check 5: without await a failure is not reported.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { routeLength } from "../layout";
import type { Layout, Route, Stop } from "../types";
import { stateCount, sweepLength } from "./blocks";
import { heldKarp } from "./heldKarp";
import { measureBest, routeBest, routeRecorded, routeSShape } from "./index";
import { localSearch } from "./localSearch";
import { sortedLength } from "./sorted";
import { joinedLength, ratliffRosenthal, ratliffRosenthalLength, sweepOrder } from "./ratliffRosenthal";

interface Case {
  layout: Layout;
  stops: Stop[];
}

const cases = (o: { blocks: [number, number]; aisles: number; stops: [number, number] }): fc.Arbitrary<Case> =>
  fc
    .record({
      aisles: fc.integer({ min: 1, max: o.aisles }),
      // Wide and narrow, short and long: which walk wins depends on the ratio.
      aislePitch: fc.oneof(fc.constantFrom(1, 3.4), fc.double({ min: 0.2, max: 12, noNaN: true })),
      depths: fc.array(fc.oneof(fc.constant(12), fc.double({ min: 1, max: 40, noNaN: true })), {
        minLength: o.blocks[0],
        maxLength: o.blocks[1],
      }),
      front: fc.constantFrom<number[]>(0, 1.5),
    })
    .chain(({ aisles, aislePitch, depths, front }) => {
      const crossAisles = [front];
      for (const d of depths) crossAisles.push(crossAisles[crossAisles.length - 1] + d);
      const back = crossAisles[crossAisles.length - 1];
      return fc.integer({ min: 0, max: aisles - 1 }).chain((depotAisle) => {
        const y = fc.oneof(
          { weight: 1, arbitrary: fc.constantFrom(...crossAisles) },
          { weight: 3, arbitrary: fc.integer({ min: 0, max: 10 }).map((k) => front + ((back - front) * k) / 10) },
          { weight: 3, arbitrary: fc.double({ min: front, max: back, noNaN: true }) },
        );
        const aisle = fc.oneof(
          { weight: 8, arbitrary: fc.constant(fc.integer({ min: 0, max: aisles - 1 })) },
          { weight: 1, arbitrary: fc.constant(fc.constant(depotAisle)) },
          { weight: 1, arbitrary: fc.integer({ min: 0, max: aisles - 1 }).map((a) => fc.constant(a)) },
        );
        return aisle
          .chain((a) => fc.array(fc.record({ aisle: a, y }), { minLength: o.stops[0], maxLength: o.stops[1], size: "max" }))
          .chain((stops) =>
            fc.boolean().map((twice) => ({
              layout: { aisles, aislePitch, crossAisles, depotAisle, aisleWidth: 1.6, crossAisleWidth: 2.4 },
              stops: twice && stops.length > 1 && stops.length < o.stops[1] ? [...stops, stops[0]] : stops,
            })),
          );
      });
    });

function checkRoute({ layout, stops }: Case, r: Route): void {
  expect([...r.order].sort((a, b) => a - b)).toEqual(stops.map((_, i) => i));
  expect(Math.abs(r.length - routeLength(layout, stops, r.order))).toBeLessThan(1e-6);
}

function bruteForce({ layout, stops }: Case): number {
  let best = Infinity;
  const order = stops.map((_, i) => i);
  const go = (k: number): void => {
    if (k === order.length) {
      best = Math.min(best, routeLength(layout, stops, order));
      return;
    }
    for (let i = k; i < order.length; i++) {
      [order[k], order[i]] = [order[i], order[k]];
      go(k + 1);
      [order[k], order[i]] = [order[i], order[k]];
    }
  };
  go(0);
  return best;
}

const near = (a: number, b: number): void => expect(Math.abs(a - b)).toBeLessThan(1e-6);

describe("Held-Karp", () => {
  for (const [name, blocks] of [["single block", [1, 1]], ["several blocks", [2, 4]]] as const) {
    it(`matches brute force, ${name}`, async () => {
      await fc.assert(
        fc.property(cases({ blocks: [...blocks], aisles: 8, stops: [0, 7] }), (c) => {
          const r = heldKarp(c.layout, c.stops);
          checkRoute(c, r);
          near(r.length, bruteForce(c));
        }),
        { numRuns: 400 },
      );
    });
  }

  it("refuses more stops than it can prove", async () => {
    const layout: Layout = { aisles: 20, aislePitch: 3, crossAisles: [0, 9, 18], depotAisle: 0, aisleWidth: 1, crossAisleWidth: 2 };
    expect(() => heldKarp(layout, Array.from({ length: 13 }, (_, aisle) => ({ aisle, y: 5 })))).toThrow(/12/);
  });
});

describe("Ratliff-Rosenthal", () => {
  it("equals Held-Karp on 20,000 random warehouses, and its order has the length the sweep proved", async () => {
    await fc.assert(
      fc.property(cases({ blocks: [1, 1], aisles: 14, stops: [1, 10] }), (c) => {
        const r = ratliffRosenthal(c.layout, c.stops);
        checkRoute(c, r);
        expect(r.exact).toBe(true);
        near(r.length, ratliffRosenthalLength(c.layout, c.stops));
        near(r.length, heldKarp(c.layout, c.stops).length);
      }),
      { numRuns: 20_000 },
    );
  }, 60_000);

  it("two sorted trips joined measure the same as one trip with all the stops", async () => {
    await fc.assert(
      fc.property(cases({ blocks: [1, 1], aisles: 14, stops: [0, 90] }), fc.nat(90), (c, cut) => {
        const a = sweepOrder(c.layout, c.stops.slice(0, cut));
        const b = sweepOrder(c.layout, c.stops.slice(cut));
        near(joinedLength(c.layout, a, b), ratliffRosenthalLength(c.layout, c.stops));
      }),
      { numRuns: 2000 },
    );
  });

  it("a whole shift in one trip: hundreds of stops in an aisle", () => {
    const layout: Layout = { aisles: 9, aislePitch: 3, crossAisles: [0, 40], depotAisle: 4, aisleWidth: 1, crossAisleWidth: 2 };
    const stops = Array.from({ length: 3000 }, (_, i) => ({ aisle: (i * i) % 9, y: (i * 7919) % 41 }));
    const r = ratliffRosenthal(layout, stops);
    checkRoute({ layout, stops }, r);
    expect(r.exact).toBe(true);
    // Repeats cost nothing, so one pick at each place must come out the same.
    const once = [...new Map(stops.map((s) => [`${s.aisle}:${s.y}`, s])).values()];
    near(r.length, ratliffRosenthal(layout, once.reverse()).length);
  });

  it("on long trips: a real order of the proven length, never beaten by local search", async () => {
    await fc.assert(
      fc.property(cases({ blocks: [1, 1], aisles: 30, stops: [20, 150] }), (c) => {
        const r = ratliffRosenthal(c.layout, c.stops);
        checkRoute(c, r);
        near(r.length, ratliffRosenthalLength(c.layout, c.stops));
        expect(localSearch(c.layout, c.stops).length).toBeGreaterThanOrEqual(r.length - 1e-6);
      }),
      { numRuns: 300 },
    );
  }, 60_000);

  it("regression: a stop a rounding error past the back aisle keeps its place in the order", async () => {
    // Found by the property above: the last bay's y and the back aisle's y come
    // from different sums, so they can differ in the last bit.
    const back = 26.406385772815444;
    const layout: Layout = { aisles: 6, aislePitch: 1, crossAisles: [0, back], depotAisle: 2, aisleWidth: 1.6, crossAisleWidth: 2.4 };
    const stops = [{ aisle: 2, y: 26.406385772815447 }, { aisle: 2, y: back }, { aisle: 0, y: 0 }, { aisle: 0, y: -1e-12 }];
    const r = routeBest(layout, stops);
    checkRoute({ layout, stops }, r);
    expect(r.method).toBe("ratliff-rosenthal");
    near(r.length, bruteForce({ layout, stops }));
  });

  it("solves cases that can be checked by hand", async () => {
    const layout: Layout = { aisles: 3, aislePitch: 5, crossAisles: [0, 20], depotAisle: 0, aisleWidth: 1, crossAisleWidth: 2 };
    // Two deep picks: up one aisle, down the other.
    near(routeBest(layout, [{ aisle: 0, y: 18 }, { aisle: 1, y: 18 }]).length, 50);
    // Two shallow picks: in and out of each.
    near(routeBest(layout, [{ aisle: 0, y: 2 }, { aisle: 1, y: 2 }]).length, 18);
    // Everything at the door.
    near(routeBest(layout, [{ aisle: 0, y: 0 }, { aisle: 0, y: 0 }]).length, 0);
  });
});

describe("the sweep over several blocks", () => {
  for (const [blocks, runs] of [[2, 6000], [3, 4000], [4, 400]] as const) {
    it(`gives the length Held-Karp proves, ${blocks} blocks`, async () => {
      await fc.assert(
        fc.property(cases({ blocks: [blocks, blocks], aisles: 10, stops: [0, 9] }), (c) => {
          near(sweepLength(c.layout, c.stops), heldKarp(c.layout, c.stops).length);
        }),
        { numRuns: runs },
      );
    }, 60_000);
  }

  it("on long trips: never beaten by local search, and close below it", async () => {
    let found = 0;
    let proven = 0;
    await fc.assert(
      fc.property(cases({ blocks: [2, 3], aisles: 14, stops: [13, 60] }), (c) => {
        const a = localSearch(c.layout, c.stops).length;
        const b = sweepLength(c.layout, c.stops);
        expect(b).toBeLessThanOrEqual(a + 1e-6);
        found += a;
        proven += b;
      }),
      { numRuns: 400 },
    );
    expect(found / proven).toBeLessThan(1.05);
  }, 60_000);

  describe("regression: four blocks, all five cross aisles walked twice or nearly", () => {
    // Nine or ten walks between two aisles had no price, so the sweep left them out
    // and called a longer route the shortest. Rare: the aisles have to be close
    // together and the blocks deep, or another route is shorter anyway.
    const floor = (aisles: number, aislePitch: number, depotAisle: number, crossAisles: number[]): Layout => ({ aisles, aislePitch, crossAisles, depotAisle, aisleWidth: 1.6, crossAisleWidth: 2.4 });
    const found: [string, Layout, [number, number][]][] = [
      ["seed 1983719275", floor(14, 0.2000000000000004, 6, [0, 12, 24, 36, 48]), [
        [0, 4.8], [2, 48], [1, 28.8], [2, 14.4], [3, 14.4], [1, 4.8], [0, 38.4], [0, 28.8], [2, 33.6], [0, 0], [1, 38.4], [0, 5e-324], [0, 1e-323],
      ]],
      ["seed -215033750", floor(8, 0.6518138885040624, 7, [1.5, 13.5, 25.5, 37.5, 49.5]), [
        [6, 39.9], [6, 30.3], [5, 35.1], [3, 6.366187973957899], [4, 49.49999999999432], [5, 15.9], [7, 39.9], [7, 27.900000499999983], [3, 13.5],
        [2, 8.654646454184546], [6, 12.700424902856781], [7, 10.589254191554263], [2, 15.9], [5, 1.5000000005000003], [1, 1.500000000000001],
        [2, 3.1961425057105557], [5, 5.574828473748574],
      ]],
      ["seed -2005296838", floor(8, 0.21003962763180303, 3, [1.5, 14.250923138246787, 26.250923138246787, 38.25092313824679, 44.88139914715274]), [
        [0, 28.158958871187043], [1, 31.866979403006916], [2, 40.54325923243747], [0, 17.521186830549], [2, 5.838139914715274], [3, 1.9200797552635829],
        [0, 1.5], [0, 14.514419744145822], [4, 27.528839488291645], [1, 18.852559658861097], [1, 44.88139914715274], [6, 40.54325923243747], [1, 1.5],
      ]],
    ];
    it.each(found)("%s: not longer than a route that was found", (_, layout, places) => {
      const stops = places.map(([aisle, y]) => ({ aisle, y }));
      const best = routeBest(layout, stops);
      checkRoute({ layout, stops }, best);
      expect(sweepLength(layout, stops)).toBeLessThanOrEqual(best.length + 1e-9);
      expect(measureBest(layout, stops).length).toBeLessThanOrEqual(best.length + 1e-9);
    });

    it("the first of them without its two doubled stops: what Held-Karp proves", () => {
      const [, layout, places] = found[0];
      const stops = places.slice(0, -2).map(([aisle, y]) => ({ aisle, y }));
      near(heldKarp(layout, stops).length, 105.6);
      near(sweepLength(layout, stops), 105.6);
    });

    it("trips much like the first: what Held-Karp proves", async () => {
      // Trips drawn at random hardly ever need such a route, so these are drawn around one that does.
      const [, layout, places] = found[0];
      await fc.assert(
        fc.property(fc.double({ min: 0.05, max: 0.6, noNaN: true }), fc.array(fc.double({ min: -2, max: 2, noNaN: true }), { minLength: 11, maxLength: 11 }), (aislePitch, moves) => {
          const stops = moves.map((dy, i) => ({ aisle: places[i][0], y: Math.min(48, Math.max(0, places[i][1] + dy)) }));
          near(sweepLength({ ...layout, aislePitch }, stops), heldKarp({ ...layout, aislePitch }, stops).length);
        }),
        { numRuns: 500 },
      );
    }, 60_000);

    it("close aisles, long trips: never beaten by local search", async () => {
      await fc.assert(
        fc.property(cases({ blocks: [4, 4], aisles: 14, stops: [13, 40] }), (c) => {
          const layout = { ...c.layout, aislePitch: c.layout.aislePitch / 10 };
          expect(sweepLength(layout, c.stops)).toBeLessThanOrEqual(localSearch(layout, c.stops).length + 1e-6);
        }),
        { numRuns: 1500 },
      );
    }, 60_000);
  });

  it("tells equal states apart from different ones: the number of states stays put", () => {
    expect([3, 4, 5].map(stateCount)).toEqual([24, 112, 568]);
  });
});

describe("every method", () => {
  for (const [name, blocks] of [["single block", [1, 1]], ["several blocks", [2, 4]]] as const) {
    it(`gives a full order with its own length, and best is never worse, ${name}`, async () => {
      await fc.assert(
        fc.property(cases({ blocks: [...blocks], aisles: 14, stops: [0, 40] }), (c) => {
          const recorded = routeRecorded(c.layout, c.stops);
          const sShape = routeSShape(c.layout, c.stops);
          const best = routeBest(c.layout, c.stops);
          for (const r of [recorded, sShape, best, localSearch(c.layout, c.stops)]) checkRoute(c, r);
          expect(recorded.order).toEqual(c.stops.map((_, i) => i));
          expect(best.length).toBeLessThanOrEqual(sShape.length + 1e-6);
          expect(best.length).toBeLessThanOrEqual(recorded.length + 1e-6);
          const measured = measureBest(c.layout, c.stops);
          expect(measured.length).toBeLessThanOrEqual(best.length + 1e-6);
          if (best.exact) near(measured.length, best.length);
          if (best.exact) expect(measured.order).toBeNull();
          expect(best.exact).toBe(best.method !== "local-search");
          expect(routeBest(c.layout, c.stops)).toEqual(best);
        }),
        { numRuns: 1500 },
      );
    }, 60_000);
  }

  it("regression: a pick at the door does not leave the best route longer than the S-shape", () => {
    // The door pick changes which side the S-shape starts from. The search used
    // to start from the S-shape without it, and ended 6.8 m longer.
    const layout: Layout = { aisles: 6, aislePitch: 3.4, crossAisles: [0, 20, 40], depotAisle: 5, aisleWidth: 1, crossAisleWidth: 1 };
    const stops = [
      [0, 15], [0, 19], [5, 25], [2, 23], [4, 29], [1, 5], [3, 27], [4, 25], [3, 13], [1, 13], [5, 0], [1, 1], [3, 9], [5, 0], [0, 1],
    ].map(([aisle, y]) => ({ aisle, y }));
    const best = routeBest(layout, stops);
    checkRoute({ layout, stops }, best);
    expect(best.method).toBe("local-search");
    expect(best.length).toBeLessThanOrEqual(routeSShape(layout, stops).length + 1e-6);
  });

  it("no stops: nothing walked", async () => {
    for (const crossAisles of [[0, 20], [0, 10, 20]]) {
      const layout: Layout = { aisles: 3, aislePitch: 5, crossAisles, depotAisle: 1, aisleWidth: 1, crossAisleWidth: 2 };
      for (const f of [routeRecorded, routeSShape, routeBest, heldKarp, localSearch]) {
        const r = f(layout, []);
        expect(r.order).toEqual([]);
        expect(r.length).toBe(0);
      }
    }
  });

  it("local search stays close to the proven best on trips small enough to prove", async () => {
    let found = 0;
    let proven = 0;
    await fc.assert(
      fc.property(cases({ blocks: [2, 3], aisles: 12, stops: [8, 12] }), (c) => {
        const a = localSearch(c.layout, c.stops).length;
        const b = heldKarp(c.layout, c.stops).length;
        expect(a).toBeGreaterThanOrEqual(b - 1e-6);
        found += a;
        proven += b;
      }),
      { numRuns: 300, seed: 7 },
    );
    expect(found / proven).toBeLessThan(1.03);
  }, 60_000);

  it("stops outside the cross aisles are still routed, without the single-block proof", async () => {
    const layout: Layout = { aisles: 3, aislePitch: 5, crossAisles: [0, 20], depotAisle: 0, aisleWidth: 1, crossAisleWidth: 2 };
    const stops = [{ aisle: 1, y: 22 }, { aisle: 0, y: 3 }];
    const r = routeBest(layout, stops);
    expect(r.method).toBe("held-karp");
    near(r.length, bruteForce({ layout, stops }));
  });
});

describe("very long trips", () => {
  /** Places all over a floor of 60 aisles, in no order. */
  const trip = (blocks: number, n: number): Case => {
    const crossAisles = Array.from({ length: blocks + 1 }, (_, i) => i * 24);
    const layout: Layout = { aisles: 60, aislePitch: 3.4, crossAisles, depotAisle: 0, aisleWidth: 1.6, crossAisleWidth: 2.4 };
    const stops = Array.from({ length: n }, (_, i) => ({ aisle: (i * 7919) % 60, y: ((i * 104_729) % 99_991) / 99_991 * blocks * 24 }));
    return { layout, stops };
  };

  // The search used to grow with the square of the trip, and a log of whole shifts did not come back.
  it.each([[2, 20_000], [3, 20_000], [5, 20_000], [3, 2_500], [3, 600], [5, 1_000], [5, 400]])("%i blocks, %i places: done in time, and no longer than the rules", (blocks, n) => {
    const c = trip(blocks, n);
    const r = routeBest(c.layout, c.stops);
    checkRoute(c, r);
    expect(r.length).toBeLessThanOrEqual(routeSShape(c.layout, c.stops).length);
    expect(r.length).toBeLessThan(routeRecorded(c.layout, c.stops).length);
    for (const rule of ["aisle-bay", "serpentine"] as const) expect(r.length).toBeLessThanOrEqual(sortedLength(c.layout, c.stops, rule) + 1e-6);
    expect(routeBest(c.layout, c.stops)).toEqual(r);
  }, 4_000);
});

describe("S-shape", () => {
  const layout: Layout = { aisles: 5, aislePitch: 3, crossAisles: [0, 20], depotAisle: 0, aisleWidth: 1, crossAisleWidth: 2 };
  const stops = [{ aisle: 3, y: 4 }, { aisle: 1, y: 15 }, { aisle: 0, y: 5 }, { aisle: 1, y: 6 }, { aisle: 0, y: 12 }];

  it("goes up one aisle and down the next", async () => {
    expect(routeSShape(layout, stops).order).toEqual([2, 4, 1, 3, 0]);
  });

  it("starts from the depot's side", async () => {
    expect(routeSShape({ ...layout, depotAisle: 4 }, stops).order).toEqual([0, 1, 3, 2, 4]);
  });

  it("with two blocks, does the far one first and works back", async () => {
    // Far block, up aisle 0 then down 1. Near block, from the nearer end, down 1, then 0 and 3.
    expect(routeSShape({ ...layout, crossAisles: [0, 10, 20] }, stops).order).toEqual([4, 1, 2, 3, 0]);
  });
});
