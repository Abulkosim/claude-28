// fc.assert returns a promise since fast-check 5: without await a failure is not reported.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { depotStop, distance, routeLength, routePath, walk } from "./layout";
import type { Layout, Pt, Stop } from "./types";

const polyline = (pts: Pt[]): number => {
  let sum = 0;
  for (let i = 1; i < pts.length; i++) sum += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return sum;
};

const layoutArb: fc.Arbitrary<Layout> = fc
  .record({
    aisles: fc.integer({ min: 1, max: 12 }),
    aislePitch: fc.double({ min: 0.5, max: 8, noNaN: true }),
    blocks: fc.array(fc.double({ min: 0.5, max: 40, noNaN: true }), { minLength: 1, maxLength: 4 }),
    front: fc.constantFrom<number[]>(0, 2.5),
  })
  .chain(({ aisles, aislePitch, blocks, front }) => {
    const crossAisles = [front];
    for (const b of blocks) crossAisles.push(crossAisles[crossAisles.length - 1] + b);
    return fc.integer({ min: 0, max: aisles - 1 }).map((depotAisle) => ({
      aisles, aislePitch, crossAisles, depotAisle, aisleWidth: 1.6, crossAisleWidth: 2.4,
    }));
  });

const stopArb = (l: Layout): fc.Arbitrary<Stop> =>
  fc.record({
    aisle: fc.integer({ min: 0, max: l.aisles - 1 }),
    y: fc.oneof(
      fc.constantFrom(...l.crossAisles),
      fc.double({ min: l.crossAisles[0], max: l.crossAisles[l.crossAisles.length - 1], noNaN: true }),
    ),
  });

const withStops = (min: number, max: number) =>
  layoutArb.chain((l) => fc.tuple(fc.constant(l), fc.array(stopArb(l), { minLength: min, maxLength: max })));

describe("distance", () => {
  it("is symmetric, zero to itself, and satisfies the triangle inequality", async () => {
    await fc.assert(
      fc.property(withStops(3, 3), ([l, [a, b, c]]) => {
        expect(distance(l, a, b)).toBeCloseTo(distance(l, b, a), 9);
        expect(distance(l, a, a)).toBe(0);
        expect(distance(l, a, c)).toBeLessThanOrEqual(distance(l, a, b) + distance(l, b, c) + 1e-9);
      }),
      { numRuns: 5000 },
    );
  });

  it("equals the length of the walk that is drawn, which starts and ends at the stops", async () => {
    await fc.assert(
      fc.property(withStops(2, 2), ([l, [a, b]]) => {
        const pts = walk(l, a, b);
        expect(polyline(pts)).toBeCloseTo(distance(l, a, b), 6);
        expect(pts[0]).toEqual({ x: a.aisle * l.aislePitch, y: a.y });
        expect(pts[pts.length - 1]).toEqual({ x: b.aisle * l.aislePitch, y: b.y });
        // Aisles change only on a cross aisle.
        for (let i = 1; i < pts.length; i++) {
          if (pts[i].x !== pts[i - 1].x) {
            expect(pts[i].y).toBe(pts[i - 1].y);
            expect(l.crossAisles).toContain(pts[i].y);
          }
        }
      }),
      { numRuns: 3000 },
    );
  });
});

describe("routeLength and routePath", () => {
  it("agree, and each mark sits on its stop", async () => {
    await fc.assert(
      fc.property(withStops(0, 8), ([l, stops]) => {
        const order = stops.map((_, i) => i).reverse();
        const { pts, marks } = routePath(l, stops, order);
        expect(polyline(pts)).toBeCloseTo(routeLength(l, stops, order), 6);
        order.forEach((i, k) => {
          expect(pts[marks[k]]).toEqual({ x: stops[i].aisle * l.aislePitch, y: stops[i].y });
        });
      }),
      { numRuns: 2000 },
    );
  });

  it("no stops is no walk, and a stop at the depot is free", async () => {
    const l: Layout = { aisles: 3, aislePitch: 3, crossAisles: [0, 20], depotAisle: 1, aisleWidth: 1, crossAisleWidth: 2 };
    expect(routeLength(l, [])).toBe(0);
    expect(routeLength(l, [depotStop(l)])).toBe(0);
    // 3 across, 5 up, and back.
    expect(routeLength(l, [{ aisle: 2, y: 5 }])).toBe(16);
  });
});
