import { beforeAll, describe, expect, it } from "vitest";
import { depotStop, distance, routeLength, routePath } from "../engine/layout";
import type { AuditInput, AuditResult } from "../engine/types";
import { CASES, makeCase, type Case } from "./dev/data";
import { buildShift, runLength, type Runs, type Shift } from "./shift";
import { cellTally } from "./tally";
import { bandParts, Bands, bandWidth } from "./bands";
import { bayLength, rackCells } from "./heat";
import { project, rackSplit } from "./project";
import { blockRoute, layTrip, numbersText, pathOf, placeNumbers, ticks } from "./trip";
import { Labels } from "./text";
import { THEMES } from "./theme";
import { advance } from "./useReplay";

const specs = {
  "one block": { ...CASES.sample, picks: 1500 },
  "two blocks, 60 aisles": { ...CASES.sixty, picks: 2500 },
  "a handful of trips": CASES.small,
};

const metres = (s: Shift, counts: ArrayLike<number>) => {
  const { pos } = s.lines;
  let m = 0;
  for (let i = 0; i + 1 < pos.length; i++) if (counts[i]) m += counts[i] * (pos[i + 1] - pos[i]);
  return m;
};
const moments = (s: Shift, n: number) => Array.from({ length: n + 1 }, (_, i) => s.span[0] + ((s.span[1] - s.span[0]) * i) / n);

describe.each(Object.entries(specs))("%s", (_name, spec) => {
  let c: Case;
  let s: Shift;
  beforeAll(() => {
    c = makeCase(spec);
    s = buildShift(c.input, c.result);
  });

  it("ends on the audit's own totals", () => {
    const end = s.metresAt(s.span[1]);
    expect(end.walked).toBeCloseTo(c.result.metres.walked, 3);
    expect(end.best).toBeCloseTo(c.result.metres.best, 3);
    expect(end.wasted).toBeCloseTo(c.result.metres.walked - c.result.metres.best, 3);
    expect(s.metresAt(Infinity)).toEqual(end);
    expect(s.metresAt(s.span[0]).walked).toBeCloseTo(0, 6);
  });

  it("splits the metres into aisles and cross aisles without losing any", () => {
    for (const view of ["walked", "best"] as const) {
      const cross = s.crossMetres[view].reduce((a, b) => a + b, 0);
      const inside = s.aisleMetres[view].reduce((a, b) => a + b, 0);
      expect(s.aisleMetres[view]).toHaveLength(c.input.layout.aisles);
      expect(inside).toBeGreaterThan(0);
      expect(inside + cross).toBeCloseTo(c.result.metres[view], 3);
    }
  });

  it("tints both racks beside each picked stop, inside the racks", () => {
    expect(s.visits.reduce((n, v) => n + v.picks, 0)).toBe(c.input.picks.length);
    expect(bayLength(s.visits.map((v) => v.y))).toBeCloseTo(1.2, 6);
    for (const width of [340, 1300]) {
      const p = project(c.input.layout, width, 2, { nameWidth: 16, doorWidth: 28 });
      const cells = rackCells(s, p);
      expect(cells).toHaveLength(2 * s.visits.length);
      const [vLo, vHi] = [Math.min(p.v0, p.v1), Math.max(p.v0, p.v1)];
      cells.forEach((q, i) => {
        const [u, du, v, dv] = p.turned ? [q.y, q.h, q.x, q.w] : [q.x, q.w, q.y, q.h];
        const { aisle } = s.visits[i >> 1];
        const edge = p.aisleEdge(aisle);
        expect(q.heat).toBeGreaterThan(0);
        expect(q.heat).toBeLessThanOrEqual(1);
        expect(i % 2 ? u : u + du).toBe(i % 2 ? edge + p.aisle : edge); // touches its own aisle
        expect(u).toBeGreaterThanOrEqual(p.u0);
        expect(u + du).toBeLessThanOrEqual(p.u1);
        expect(v).toBeGreaterThanOrEqual(vLo + p.cross - 1);
        expect(v + dv).toBeLessThanOrEqual(vHi - p.cross + 1);
      });
    }
  });

  it("only counts up", () => {
    let last = { walked: -1e-6, best: -1e-6, wasted: -1e-6 };
    for (const t of moments(s, 3000)) {
      const now = s.metresAt(t);
      for (const k of ["walked", "best", "wasted"] as const) expect(now[k]).toBeGreaterThanOrEqual(last[k] - 1e-6);
      expect(now.walked - now.best).toBeCloseTo(now.wasted, 6);
      last = now;
    }
  });

  it("walks exactly each trip's route lengths, and its red is exactly its own waste", () => {
    const sum = (r: Runs, k: number, of: (i: number) => number) => {
      let m = 0;
      for (let i = r.tour[k]; i < r.tour[k + 1]; i++) m += runLength(s.lines, r, i) * of(i);
      return m;
    };
    let tidy = 0;
    c.result.tours.forEach((t, k) => {
      expect(sum(s.walked, k, () => 1)).toBeCloseTo(t.walked, 6);
      expect(sum(s.best, k, () => 1)).toBeCloseTo(t.best, 6);
      expect(sum(s.walked, k, (i) => s.walked.waste[i])).toBeCloseTo(t.walked - t.best, 5);
      if (t.walked - t.best > 1e-9) return;
      tidy++;
      for (let i = s.walked.tour[k]; i < s.walked.tour[k + 1]; i++) expect(s.walked.waste[i]).toBe(0);
    });
    expect(tidy).toBeGreaterThan(0);
    for (const w of s.walked.waste) expect(w >= 0 && w <= 1).toBe(true);
  });

  it("the red on the map adds up to the wasted metres, at the end and on the way", () => {
    const { walked, best } = c.result.metres;
    const red = cellTally(s, "walked");
    expect(Math.abs(metres(s, red(Infinity).waste) - (walked - best))).toBeLessThan(1);
    expect(metres(s, cellTally(s, "best")(Infinity).waste)).toBe(0);
    // Between two moments the cells hold only whole stretches, so a little behind the running total.
    const slack = 6 * new Set(c.input.picks.map((p) => p.picker)).size;
    for (const t of moments(s, 20)) expect(Math.abs(metres(s, red(t).waste) - s.metresAt(t).wasted)).toBeLessThan(slack);
  });

  it("aisle and cross-aisle read-outs add up to the wasted metres, and match the red drawn there", () => {
    const { walked, best } = c.result.metres;
    const add = (v: number[]) => v.reduce((a, b) => a + b, 0);
    expect(s.crossMetres.extra).toHaveLength(c.input.layout.crossAisles.length);
    expect(Math.abs(add(s.aisleMetres.extra) + add(s.crossMetres.extra) - (walked - best))).toBeLessThan(1);
    const { waste } = cellTally(s, "walked")(Infinity);
    const { pos, first, aisles, count } = s.lines;
    for (let l = 0; l < count; l++) {
      let m = 0;
      for (let i = first[l]; i + 1 < first[l + 1]; i++) m += waste[i] * (pos[i + 1] - pos[i]);
      expect(l < aisles ? s.aisleMetres.extra[l] : s.crossMetres.extra[l - aisles]).toBeCloseTo(m, 3);
    }
  });

  it("follows the same corners as routePath", () => {
    const { pos } = s.lines;
    const { layout } = c.input;
    const tours = c.input.tours.slice(0, 60);
    tours.forEach((_, k) => {
      for (const [r, order] of [[s.walked, undefined], [s.best, s.bestOrder(k)]] as const) {
        const at = (i: number, cut: number) => {
          const l = r.line[i];
          return l < layout.aisles
            ? [l * layout.aislePitch, pos[cut]]
            : [pos[cut], layout.crossAisles[l - layout.aisles]];
        };
        const mine: number[][] = [];
        for (let i = r.tour[k]; i < r.tour[k + 1]; i++) {
          const from = at(i, r.from[i]);
          if (mine.length) expect(from).toEqual(mine[mine.length - 1]);
          else mine.push(from);
          mine.push(at(i, r.to[i]));
        }
        const has = new Set(mine.map(String));
        for (const p of routePath(layout, s.tourStops(k), order).pts) expect(has).toContain(String([p.x, p.y]));
      }
    });
  });

  it("counts of cells add up to the route lengths", () => {
    const w = cellTally(s, "walked")(Infinity);
    expect(metres(s, w.needed) + metres(s, w.waste)).toBeCloseTo(c.result.metres.walked, 3);
    expect(metres(s, cellTally(s, "best")(Infinity).needed)).toBeCloseTo(c.result.metres.best, 3);
  });

  it("keeps every band inside its walkway and inside the floor, at any moment, size and mix", () => {
    const bands = new Bands(s);
    const { layout } = c.input;
    for (const width of [340, 900, 1300]) {
      const p = project(layout, width, 2, { nameWidth: 16, doorWidth: 28 });
      const [vLo, vHi] = [Math.min(p.v0, p.v1), Math.max(p.v0, p.v1)];
      for (const [t, mix] of [[Infinity, 0], [Infinity, 1], [Infinity, 0.4], [s.span[0] + 0.3 * (s.span[1] - s.span[0]), 0]]) {
        for (const b of bands.at(t, mix, p)) {
          const aisle = b.line < layout.aisles;
          const edge = aisle ? p.aisleEdge(b.line) : p.crossEdge(b.line - layout.aisles);
          const room = aisle ? p.aisle : p.cross;
          for (const pts of [b.ink, b.red]) {
            for (let i = 0; i < pts.length; i += 2) {
              const [u, v] = p.turned ? [pts[i + 1], pts[i]] : [pts[i], pts[i + 1]];
              const across = aisle ? u : v;
              expect(across).toBeGreaterThanOrEqual(edge - 1);
              expect(across).toBeLessThanOrEqual(edge + room + 1);
              expect(u).toBeGreaterThanOrEqual(p.u0);
              expect(u).toBeLessThanOrEqual(p.u1);
              expect(v).toBeGreaterThanOrEqual(vLo - 1e-6);
              expect(v).toBeLessThanOrEqual(vHi + 1e-6);
            }
          }
        }
      }
    }
  });

  it("has no red in the best order, and slimmer bands", () => {
    const p = project(c.input.layout, 1200, 2);
    const bands = new Bands(s);
    const area = (q: number[]) => {
      let a = 0;
      for (let i = 0; i < q.length; i += 2) {
        const j = (i + 2) % q.length;
        a += q[i] * q[j + 1] - q[j] * q[i + 1];
      }
      return Math.abs(a) / 2;
    };
    const total = (mix: number) => bands.at(Infinity, mix, p).reduce((sum, b) => sum + area(b.ink) + area(b.red), 0);
    const reds = (mix: number) => bands.at(Infinity, mix, p).filter((b) => b.red.length).length;
    expect(reds(0)).toBeGreaterThan(0);
    expect(reds(1)).toBe(0);
    expect(total(1)).toBeLessThan(total(0) * 0.97);
  });

  it("gives the same counts whichever way the cursor got there", () => {
    for (const view of ["walked", "best"] as const) {
      const jumping = cellTally(s, view);
      for (const share of [0.7, 0.1, 0.95, 0.4, 0, 1, 0.55]) {
        const t = s.span[0] + share * (s.span[1] - s.span[0]);
        expect(jumping(t)).toEqual(cellTally(s, view)(t));
      }
    }
  });

  it("is at each stop when it was picked", () => {
    c.input.tours.slice(0, 40).forEach((tour, k) => {
      const r = s.walked;
      tour.picks.forEach((p, leg) => {
        for (let i = r.tour[k]; i < r.tour[k + 1]; i++) {
          if (r.leg[i] <= leg) expect(r.t1[i]).toBeLessThanOrEqual(c.input.picks[p].t + 1);
          else expect(r.t0[i]).toBeGreaterThanOrEqual(c.input.picks[p].t - 1);
        }
      });
      const first = distance(c.input.layout, depotStop(c.input.layout), s.tourStops(k)[0]);
      expect(c.input.picks[tour.picks[0]].t - s.trips.t0[k]).toBeCloseTo(Math.min(180_000, (first / 1.2) * 1000), 0);
    });
  });

  it("is deterministic", () => {
    const again = buildShift(c.input, c.result);
    expect(again.walked).toEqual(s.walked);
    expect(again.best).toEqual(s.best);
    expect(again.aisleTraffic).toEqual(s.aisleTraffic);
  });

  it("read-outs during the replay give the figures so far, and the whole shift's only at the end", () => {
    const bands = new Bands(s);
    const add = (v: number[]) => v.reduce((x, y) => x + y, 0);
    for (const view of ["walked", "best"] as const) {
      const end = { aisle: s.aisleMetres, cross: s.crossMetres };
      for (const t of [null, s.span[1]]) {
        const all = bands.metres(view, t);
        for (const kind of ["aisle", "cross"] as const) {
          all[kind].metres.forEach((m, i) => expect(m).toBeCloseTo(end[kind][view][i], 3));
          all[kind].wasted.forEach((m, i) => expect(m).toBeCloseTo(view === "best" ? 0 : end[kind].extra[i], 3));
        }
      }
      // Out of order on purpose: the slider goes both ways.
      for (const share of [0.5, 0.1, 0.8, 0.02]) {
        const t = s.span[0] + share * (s.span[1] - s.span[0]);
        const now = bands.metres(view, t);
        // The same, counted run by run: whole cells behind each picker.
        const r = s[view];
        const { pos } = s.lines;
        const want = new Array<number>(s.lines.count).fill(0);
        const red = new Array<number>(s.lines.count).fill(0);
        for (let i = 0; i < r.n; i++) {
          if (r.t0[i] >= t) continue;
          const at = pos[r.from[i]] + (pos[r.to[i]] - pos[r.from[i]]) * Math.min(1, (t - r.t0[i]) / (r.t1[i] - r.t0[i]));
          const dir = Math.sign(r.to[i] - r.from[i]);
          for (let c = r.from[i]; c !== r.to[i] && (r.t1[i] <= t || (at - pos[c + dir]) * dir >= 0); c += dir) {
            const d = Math.abs(pos[c + dir] - pos[c]);
            want[r.line[i]] += d;
            red[r.line[i]] += d * r.waste[i];
          }
        }
        [...now.aisle.metres, ...now.cross.metres].forEach((m, l) => expect(m).toBeCloseTo(want[l], 3));
        [...now.aisle.wasted, ...now.cross.wasted].forEach((m, l) => expect(m).toBeCloseTo(red[l], 3));
        expect(add(now.aisle.metres)).toBeLessThan(add(s.aisleMetres[view]));
      }
    }
  });

  it("keeps a selected route inside the walkways, unbroken, from the door and back to it", () => {
    const { layout } = c.input;
    for (const width of [340, 1300]) {
      const p = project(layout, width, 2, { nameWidth: 16, doorWidth: 28 });
      const half = (n: number) => n / 2 + 1.01;
      const inside = (x: number, y: number) => {
        const [u, v] = p.turned ? [y, x] : [x, y];
        const near = (edge: number, size: number, at: number) => Math.abs(at - edge - size / 2) <= half(size);
        return (
          layout.crossAisles.some((_, i) => near(p.crossEdge(i), p.cross, v)) ||
          Array.from({ length: layout.aisles }, (_, i) => i).some((i) => near(p.aisleEdge(i), p.aisle, u))
        );
      };
      const [vLo, vHi] = [Math.min(p.v0, p.v1), Math.max(p.v0, p.v1)];
      for (let k = 0; k < Math.min(60, c.input.tours.length); k++) {
        const trip = layTrip(s, k);
        for (const view of ["walked", "best"] as const) {
          const { segs, total, stops } = pathOf(p, trip, trip[view]);
          const door = [p.x(layout.depotAisle * layout.aislePitch, 0), p.y(layout.depotAisle * layout.aislePitch, 0)];
          expect([segs[0].x0, segs[0].y0]).toEqual(door);
          segs.forEach((q, i) => {
            const next = segs[i + 1];
            const to = next ? [next.x0, next.y0] : door;
            expect(q.x1).toBeCloseTo(to[0], 6);
            expect(q.y1).toBeCloseTo(to[1], 6);
            for (const [x, y] of [[q.x0, q.y0], [q.x1, q.y1], [(q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2]]) {
              expect(inside(x, y)).toBe(true);
              const [u, v] = p.turned ? [y, x] : [x, y];
              expect(u >= p.u0 && u <= p.u1 && v >= vLo && v <= vHi).toBe(true);
            }
            if (view === "best") expect(q.red).toBe(false);
          });
          // Dots lie on the line, in the order they are numbered.
          for (const q of stops) expect(q.d > 0 && q.d < total).toBe(true);
          for (let i = 1; i < stops.length; i++) expect(stops[i].d).toBeGreaterThanOrEqual(stops[i - 1].d - 1e-6);
        }
      }
    }
  });

  it("numbers every pick of a selected trip once", () => {
    for (let k = 0; k < Math.min(50, c.input.tours.length); k++) {
      const trip = layTrip(s, k);
      const n = c.input.tours[k].picks.length;
      expect(trip.walked.marks.length).toBeLessThanOrEqual(n);
      expect(trip.walked.marks.length).toBe(new Set(s.tourStops(k).map((q) => `${q.aisle}|${q.y}`)).size);
      for (const m of trip.walked.marks) expect(trip.walked.strokes[m.stroke].line).toBe(m.aisle);
    }
  });

  it("prints every stop number of every trip in some label, on a desktop and on a phone", () => {
    // Digits in the page's 13 px semibold are close to 0.6 of the size wide.
    const ctx = { font: "", measureText: (t: string) => ({ width: t.length * 0.6 * 26 }) } as unknown as CanvasRenderingContext2D;
    for (const [width, maxHeight] of [[1296, 560], [350, undefined]] as const) {
      const p = project(c.input.layout, width, 2, { nameWidth: 16, doorWidth: 30, maxHeight });
      for (let k = 0; k < Math.min(150, c.input.tours.length); k++) {
        const trip = layTrip(s, k);
        for (const view of ["walked", "best"] as const) {
          const { segs, stops } = pathOf(p, trip, trip[view]);
          const labels = new Labels(ctx, p, THEMES.day, "x");
          blockRoute(labels, segs, stops, ticks(segs, stops, 2), 2);
          const printed = placeNumbers(labels, stops, 2);
          const all = Array.from({ length: c.input.tours[k].picks.length }, (_, i) => i + 1);
          expect(printed.flatMap((l) => l.nums).sort((a, b) => a - b), `trip ${k} ${view} at ${width}`).toEqual(all);
          for (const { text, nums } of printed) {
            const more = / \+(\d+)$/.exec(text);
            // Shortened labels say how many they leave out; the others show them all.
            if (more) expect(text.split(", ").length + Number(more[1])).toBe(nums.length);
            else expect(text).toBe(numbersText(nums));
          }
        }
      }
    }
  });

  it("keeps direction ticks clear of each other and of the stops", () => {
    for (const width of [350, 900]) {
      const p = project(c.input.layout, width, 2, { nameWidth: 16, doorWidth: 30 });
      for (let k = 0; k < Math.min(60, c.input.tours.length); k++) {
        const trip = layTrip(s, k);
        const { segs, stops } = pathOf(p, trip, trip.walked);
        const marks = ticks(segs, stops, 2);
        marks.forEach((a, i) => {
          for (const b of [...stops, ...marks.slice(i + 1)]) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(48);
        });
      }
    }
  });

  it("never draws more than two lines side by side, and says how many walks each stands for", () => {
    for (let k = 0; k < Math.min(60, c.input.tours.length); k++) {
      const { strokes, repeats } = layTrip(s, k).walked;
      const all = strokes.flatMap((q) => q.pieces.map((e) => ({ ...e, line: q.line })));
      for (const line of new Set(all.map((q) => q.line))) {
        const pieces = all.filter((q) => q.line === line);
        const cuts = [...new Set(pieces.flatMap((q) => [q.a, q.b]))].sort((a, b) => a - b);
        for (let i = 0; i + 1 < cuts.length; i++) {
          const mid = (cuts[i] + cuts[i + 1]) / 2;
          const on = (q: { a: number; b: number }) => mid > Math.min(q.a, q.b) && mid < Math.max(q.a, q.b);
          const here = pieces.filter(on);
          const lanes = new Set(here.map((q) => q.lane));
          expect(lanes.size).toBeLessThanOrEqual(2);
          for (const lane of lanes) {
            const same = here.filter((q) => q.lane === lane);
            // One lane is one colour, so a red line never hides a needed walk.
            expect(new Set(same.map((q) => q.red)).size).toBe(1);
            expect(repeats.find((q) => q.line === line && q.lane === lane && on(q))?.times ?? 1).toBe(same.length);
          }
        }
      }
    }
  });
});

describe("size on the page", () => {
  const { layout } = makeCase({ ...CASES.sample, picks: 50 }).input;
  const text = { nameWidth: 16, doorWidth: 30 };

  it("draws every rack face equally deep, ends included", () => {
    for (const width of [340, 700, 1296, 1700]) {
      const p = project(layout, width, 2, text);
      const [lo, hi] = [p.aisleEdge(0) - p.u0, p.u1 - p.aisleEdge(layout.aisles - 1) - p.aisle];
      const [mid] = rackSplit(p.aisleEdge(0) + p.aisle, p.aisleEdge(1), 2);
      expect(Math.abs(lo - (mid - p.aisleEdge(0) - p.aisle))).toBeLessThanOrEqual(1);
      expect(hi).toBe(lo);
    }
  });

  it("fits both the width and the height it is given, and keeps its shape", () => {
    for (const width of [300, 390, 700, 1296, 1700]) {
      for (const maxHeight of [300, 420, 560, undefined]) {
        for (const depotAisle of [0, layout.aisles - 1]) {
          const p = project({ ...layout, depotAisle }, width, 2, { ...text, maxHeight });
          expect(p.w).toBeLessThanOrEqual(width * 2);
          if (maxHeight) expect(p.h).toBeLessThanOrEqual(maxHeight * 2 + 2);
          expect((p.pitch / layout.aislePitch) / p.s).toBeGreaterThan(0.88);
          expect((p.pitch / layout.aislePitch) / p.s).toBeLessThan(1.12);
        }
      }
    }
    expect(project(layout, 1296, 2, { ...text, maxHeight: 420 }).w).toBeLessThan(project(layout, 1296, 2, text).w);
  });
});

describe("band widths", () => {
  const scale = { k: 2, power: 0.65, aisle: 40, cross: 60 };

  it("red takes the share of the width that waste has of the traffic", () => {
    const { width, red } = bandWidth(27, 9, scale, 40);
    expect(width).toBeCloseTo(2 * 36 ** 0.65, 9);
    expect(red / width).toBeCloseTo(9 / 36, 9);
    expect(bandWidth(27, 0, scale, 40).red).toBe(0);
    const clamped = bandWidth(3000, 1000, scale, 40);
    expect(clamped).toEqual({ width: 40, red: 10 });
  });

  it("draws nothing where nobody walked, and at least a pixel where someone did", () => {
    expect(bandWidth(0, 0, scale, 40)).toEqual({ width: 0, red: 0 });
    expect(bandWidth(1, 0, { ...scale, k: 0.01 }, 40).width).toBe(1);
  });

  it("never draws red thinner than can be read, nor touching the ink, and keeps the share above that", () => {
    for (const dpr of [1, 2]) {
      expect(bandParts(20 * dpr, 8 * dpr, dpr, 60 * dpr, true)).toEqual({ ink: 12 * dpr, gap: dpr, red: 8 * dpr });
      expect(bandParts(20 * dpr, 0.4 * dpr, dpr, 60 * dpr, true)).toEqual({ ink: 19.6 * dpr, gap: dpr, red: 1.5 * dpr });
      expect(bandParts(20 * dpr, 0.2 * dpr, dpr, 60 * dpr, false)).toEqual({ ink: 20 * dpr, gap: 0, red: 0 });
      const full = bandParts(40 * dpr, 10 * dpr, dpr, 40 * dpr, true);
      expect(full.ink + full.gap + full.red).toBeCloseTo(40 * dpr, 9);
      expect(full.red / full.ink).toBeCloseTo(1 / 3, 9);
    }
  });

  it("lets the busiest aisle fill its walkway but for a hair of floor, on one scale", () => {
    for (const name of ["sample", "sixty"] as const) {
      const made = makeCase({ ...CASES[name], picks: 4000 });
      const bands = new Bands(buildShift(made.input, made.result));
      for (const width of [350, 900, 1296]) {
        const p = project(made.input.layout, width, 2);
        const scale = bands.scale(p);
        const drawn = bands.ghosts(Infinity, p).filter((b) => b.outer.length);
        expect(scale.aisle).toBe(p.aisle - 4);
        expect(scale.cross).toBe(p.cross - 4);
        const across = p.turned ? 1 : 0;
        const spans = drawn.slice(0, made.input.layout.aisles).map((b) => {
          const v = b.outer.filter((_, i) => i % 2 === across);
          return Math.max(...v) - Math.min(...v);
        });
        expect(Math.max(...spans)).toBeLessThanOrEqual(p.aisle - 4 + 0.01);
        expect(Math.max(...spans)).toBeGreaterThan((p.aisle - 4) * 0.9);
      }
    }
  });

  it("never lets the legibility floor make a band look worse than its number", () => {
    for (const dpr of [1, 2, 3]) {
      for (let w = 1; w <= 40; w += 0.5) {
        for (let share = 0; share <= 1; share += 0.02) {
          const width = w * dpr;
          const red = width * share;
          const b = bandParts(width, red, dpr, 36 * dpr, true);
          expect(b.red).toBeLessThanOrEqual(Math.max(red, 0.3 * width) + 1e-9);
          expect(b.ink + b.gap + b.red).toBeLessThanOrEqual(Math.max(width, 36 * dpr) + 1e-9);
          if (w >= 6) continue;
          // Thin bands: the true share or nothing, and never wider than the traffic.
          expect(b.gap).toBe(0);
          expect(b.red).toBe(red < 0.5 * dpr ? 0 : red);
          expect(b.ink + b.red).toBeCloseTo(width, 9);
        }
      }
    }
  });

  it("draws the counted share on a known floor, and leaves the red's place empty in the best order", () => {
    const c = makeCase(CASES.small);
    const s = buildShift(c.input, c.result);
    const { needed, waste } = cellTally(s, "walked")(Infinity);
    const p = project(c.input.layout, 1200, 2);
    const bands = new Bands(s);
    const scale = bands.scale(p);
    const { first, aisles } = s.lines;
    const across = p.turned ? 0 : 1;
    const start = (q: number[]) => q[across];
    const end = (q: number[]) => q[q.length - 2 + across];
    const best = bands.at(Infinity, 1, p);
    const ghosts = bands.ghosts(Infinity, p);
    const walked = bands.at(Infinity, 0, p);
    // Cross aisles are not eased, so the first knot of a cross band is its first cell exactly.
    const cross = walked.map((b, i) => ({ b, ghost: ghosts[i] })).filter(({ b }) => b.line >= aisles && b.red.length);
    expect(cross.length).toBeGreaterThan(0);
    for (const { b, ghost } of cross) {
      let cell = first[b.line];
      while (!(needed[cell] + waste[cell])) cell++;
      const { width, red } = bandWidth(needed[cell], waste[cell], scale, scale.cross);
      const want = bandParts(width, red, 2, scale.cross, true);
      expect(Math.abs(end(b.ink) - start(b.ink))).toBeCloseTo(want.ink + (want.gap ? 0 : Math.min(want.red, 0.5)), 6);
      expect(Math.abs(end(b.red) - start(b.red))).toBeCloseTo(want.red, 6);
      if (want.gap) expect(Math.abs(start(b.red) - end(b.ink))).toBeCloseTo(want.gap, 6);
      expect(Math.abs(end(ghost.outer) - start(ghost.outer))).toBeCloseTo(want.ink + want.gap + want.red, 6);
    }
    expect(best.every((b) => b.red.length === 0)).toBe(true);
  });
});

it("reads the bay length from the stops, whatever it is", () => {
  expect(bayLength([1.8, 3, 4.2, 5.4, 9, 10.2, 11.4])).toBeCloseTo(1.2, 6);
  expect(bayLength([0.4, 1.2, 2, 2.8, 3.6])).toBeCloseTo(0.8, 6);
  expect(bayLength([...Array.from({ length: 40 }, (_, i) => i * 2.7), 5.5])).toBeCloseTo(2.7, 6); // one odd stop
  expect(bayLength([3])).toBeGreaterThan(0);
});

describe("odd shifts", () => {
  const layout = { aisles: 3, aislePitch: 3, crossAisles: [0, 12], depotAisle: 0, aisleWidth: 1.6, crossAisleWidth: 2.4 };
  const make = (trips: { t: number[]; at: [number, number][] }[]) => {
    const input: AuditInput = { layout, stops: {}, picks: [], tours: [], params: { cartOrders: 1, batchWindowMin: 1, maxSwaps: 0 } };
    const tours: AuditResult["tours"] = [];
    trips.forEach(({ t, at }, k) => {
      const picks = at.map(([aisle, y], i) => {
        const loc = `${aisle}-${y}`;
        input.stops[loc] = { aisle, y };
        input.picks.push({ row: 1, t: t[i], picker: "p", order: "", tour: "", loc, sku: "", qty: 1 });
        return input.picks.length - 1;
      });
      input.tours.push({ id: `${k}`, picker: "p", start: t[0], end: t[t.length - 1], picks, orders: [] });
      const stops = at.map(([aisle, y]) => ({ aisle, y }));
      const length = routeLength(layout, stops);
      tours.push({ walked: length, best: length, sShape: length, sorted: length, bestOrder: at.map((_, i) => i), exact: true, method: "recorded" });
    });
    const total = tours.reduce((n, r) => n + r.walked, 0);
    return buildShift(input, { tours, metres: { walked: total, best: total } } as AuditResult);
  };

  it("takes an empty log", () => {
    const s = make([]);
    expect(s.metresAt(5)).toEqual({ walked: 0, best: 0, wasted: 0 });
  });

  it("takes a pick at the door, and picks that share a timestamp", () => {
    const s = make([{ t: [1000], at: [[0, 0]] }, { t: [5000, 5000, 5000], at: [[2, 4], [1, 8], [1, 8]] }]);
    const end = s.metresAt(s.span[1]);
    expect(end.walked).toBeCloseTo(6 + 4 + 4 + 3 + 8 + 8 + 3, 6);
    expect(end.wasted).toBeCloseTo(0, 6);
    expect(s.aisleTraffic.walked).toEqual([0, 1, 1]);
  });

  it("the replay clock jumps over a night", () => {
    const day = 86_400_000;
    const s = make([{ t: [1e6], at: [[1, 5]] }, { t: [1e6 + day], at: [[1, 5]] }]);
    expect(s.idle).toHaveLength(1);
    const [from, to] = s.idle[0];
    expect(advance(s, from - 100, 300)).toBeCloseTo(to + 200, 3);
    expect(advance(s, s.span[1] - 1, 1e9)).toBe(s.span[1]);
  });
});

it("builds a 100,000-pick shift in under 1.5 s", () => {
  const c = makeCase(CASES.heavy);
  const t = performance.now();
  buildShift(c.input, c.result);
  expect(performance.now() - t).toBeLessThan(1500);
});
