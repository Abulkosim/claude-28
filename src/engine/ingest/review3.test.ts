import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { DEFAULT_FLOOR, type FloorParams, type TourOptions } from "../types";
import { distance, routeLength } from "../layout";
import { routeBest } from "../routing/index";
import { guessColumns, guessLocationPattern, locationValues, prepare, readTable } from "./index";

/**
 * The third review: 245 exports whose true walk is known. What was still wrong
 * is how rows become trips when the clock is coarse, a number is missing, or
 * one person has several lists on a cart. The numbers are the reviewer's items.
 */

interface Line {
  t: number;
  who: string;
  trip: number;
  order: number;
  a: number;
  b: number;
  l: number;
}
type Cells = [string, (r: Line, i: number) => string][];

const START = Date.UTC(2026, 9, 13, 6);
const WHO = ["Aziz", "Timur", "Dilnoza", "Lea", "Marco", "Nodira"];
const p2 = (n: number) => String(n).padStart(2, "0");
const iso = (t: number) => new Date(t).toISOString().slice(0, 19).replace("T", " ");
const place = (r: Line) => `${"ABCDEFGHIJKL"[r.a]}-${p2(r.b)}-${r.l}`;

interface Walk {
  /** Bays and aisles, for a small floor. */
  size?: [number, number];
  /** Seconds a pick takes, at least. */
  pick?: number;
  /** The aisle of the door. */
  door?: number;
  trips?: number;
  people?: number;
  /** Orders on a cart, and lines in an order. */
  orders?: number;
  lines?: [number, number];
  /** Orders of a cart one after another, or their lines mixed. */
  mixed?: boolean;
  days?: number;
}

/** People who really walk: 12 aisles of 24 bays, 8 to 22 seconds a pick, 40 to 80 at the door. */
function walk({ trips = 90, people = 6, orders = 1, lines = [3, 8], mixed = false, days = 1, size: [bays, aisles] = [24, 12], pick = 8, door: gate = 0 }: Walk = {}): Line[] {
  let x = 11;
  const rnd = (n: number) => ((x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff) >>> 8) % n;
  const layout = { aisles, aislePitch: 3.4, crossAisles: [0, bays * 1.2 + 2.4], depotAisle: 0, aisleWidth: 2, crossAisleWidth: 2.4 };
  const door = { aisle: gate, y: 0 };
  const out: Line[] = [];
  let order = 1000;
  for (let d = 0; d < days; d++) {
    const free = Array.from({ length: people }, (_, i) => START + d * 86_400_000 + i * 9000);
    for (let n = 0; n < trips / days; n++) {
      const w = free.indexOf(Math.min(...free));
      const load: { order: number; a: number; b: number; l: number }[] = [];
      for (let o = 0; o < orders; o++, order++) for (let k = lines[0] + rnd(lines[1] - lines[0] + 1); k > 0; k--) load.push({ order, a: rnd(aisles), b: 1 + rnd(bays), l: 1 + rnd(4) });
      if (mixed) load.sort((p, q) => p.a - q.a || p.b - q.b);
      let at = door;
      for (const p of load) {
        const next = { aisle: p.a, y: 1.2 + (p.b - 0.5) * 1.2 };
        free[w] += (distance(layout, at, next) / 1.2 + pick + rnd(15)) * 1000;
        out.push({ ...p, t: Math.floor(free[w] / 1000) * 1000, who: WHO[w], trip: d * 1000 + n });
        at = next;
      }
      free[w] += (distance(layout, at, door) / 1.2 + 40 + rnd(40)) * 1000;
    }
  }
  return out.sort((p, q) => p.t - q.t);
}

const STD: Cells = [["Time", (r) => iso(r.t)], ["Picker", (r) => r.who], ["Order", (r) => `SO-${r.order}`], ["Location", place]];
const without = (...names: string[]) => STD.filter(([h]) => !names.includes(h));
const but = (change: Partial<Record<string, (r: Line, i: number) => string>>): Cells => STD.map(([h, f]) => [h, change[h] ?? f]);
const csv = (cols: Cells, lines: Line[]) => [cols.map((c) => c[0]), ...lines.map((r, i) => cols.map((c) => c[1](r, i)))].map((r) => r.join(",")).join("\n");

function open(file: string | Uint8Array, floor: Partial<FloorParams> = {}, tours?: TourOptions) {
  const table = readTable(typeof file === "string" ? strToU8(file) : file, "log.csv");
  const guess = guessColumns(table);
  const pattern = guessLocationPattern(locationValues(table, guess.mapping));
  const built = prepare(table, guess.mapping, pattern, { ...DEFAULT_FLOOR, ...floor }, tours);
  const walked = built.tours.reduce((m, t) => m + routeLength(built.floor.layout, t.picks.map((p) => built.floor.stops[built.picks[p].loc])), 0);
  const best = built.tours.reduce((m, t) => m + routeBest(built.floor.layout, t.picks.map((p) => built.floor.stops[built.picks[p].loc])).length, 0);
  return { table, ...guess, pattern, ...built, walked, waste: walked - best, kinds: built.doubts.map((d) => d.kind) };
}
const doubt = (got: ReturnType<typeof open>, kind: string) => got.doubts.find((d) => d.kind === kind);

/** What the walk is with the true trips. */
const TRUE = (lines: Line[], floor: Partial<FloorParams> = {}) => open(csv([...STD, ["Trip", (r) => `T${r.trip}`]], lines), floor, { rule: "trip-column" });
/** The same walk, and the same waste, as far as a person would notice. */
function near(got: ReturnType<typeof open>, lines: Line[], share = 0.03, floor: Partial<FloorParams> = {}) {
  const want = TRUE(lines, floor);
  expect(Math.abs(got.walked / want.walked - 1)).toBeLessThan(share);
  expect(Math.abs(got.waste - want.waste) / want.walked).toBeLessThan(share);
}
const MIN = { Time: (r: Line) => iso(r.t).slice(0, 16) };
const TRIP: Cells[number] = ["Trip", (r) => `T${r.trip}`];

describe("1. several lists on one cart", () => {
  const lines = walk({ trips: 60, orders: 4, lines: [2, 4], mixed: true });
  const list: Cells[number] = ["Pick list no", (r) => `L${r.order}`];

  for (const [name, cols] of [["with an order column", [...STD, list]], ["without one", [...without("Order"), list]]] as const) {
    it(`are one walk, and it says so: ${name}`, () => {
      const got = open(csv([...cols], lines));
      near(got, lines);
      expect(doubt(got, "trips-merged")).toMatchObject({ level: "warn", example: "Pick list no" });
      // A list that nothing else overlaps is a walk of its own.
      expect(doubt(got, "trips-merged")!.n).toBeGreaterThan(230);
    });
  }

  it("one after another on the cart are one walk too, once lists are seen to share one", () => {
    const two = walk({ trips: 60, orders: 2, lines: [2, 4], mixed: true });
    near(open(csv([...STD, list], two)), two);
  });

  it("trips of two people under one name stay apart, and the name is doubted", () => {
    const shared = walk({ trips: 80 }).map((r) => ({ ...r, who: WHO[WHO.indexOf(r.who) >> 1] }));
    for (const cols of [[...STD, TRIP], STD] as Cells[]) {
      const got = open(csv(cols, shared));
      expect(got.tours).toHaveLength(80);
      expect(doubt(got, "shared-names")).toEqual({ kind: "shared-names", level: "warn", n: 3, m: 3 });
    }
  });
});

describe("2. times to the minute", () => {
  it("orders one after another on a cart are still joined, and both readings are named", () => {
    const lines = walk({ trips: 60, orders: 3, lines: [2, 4] });
    const got = open(csv(but(MIN), lines));
    near(got, lines);
    expect(got.kinds).toEqual(["two-readings", "minute-times"]);
  });

  it("each order from the door stays apart", () => {
    const got = open(csv(but(MIN), walk()));
    expect(got.tours).toHaveLength(90);
    expect(got.kinds).toEqual(["minute-times"]);
  });

  it("orders picked in turns are not cut into pieces", () => {
    const lines = walk({ trips: 60, orders: 8, lines: [1, 3], mixed: true, pick: 3 });
    near(open(csv(but(MIN), lines)), lines, 0.04);
  });

  it("inside a trip the order of the file stands", () => {
    const lines = walk({ trips: 12, people: 3, orders: 25, lines: [2, 4], mixed: true, pick: 1 });
    const got = open(csv(but(MIN), lines));
    expect(got.tours).toHaveLength(12);
    expect(got.walked).toBeCloseTo(TRUE(lines).walked, 5);
  });

  it("a trolley with one number all day is cut at the door", () => {
    const lines = walk({ trips: 60, orders: 4, lines: [2, 4] });
    near(open(csv([...but(MIN), ["Carrito", (r) => `C${WHO.indexOf(r.who)}`]], lines)), lines);
  });
});

describe("3. no picker column", () => {
  for (const pick of [330, 420]) {
    it(`a real trip number is not cut at slow picks: ${pick} s`, () => {
      const lines = walk({ trips: 40, pick });
      const got = open(csv([...without("Picker"), TRIP], lines));
      expect(got.tours).toHaveLength(40);
      expect(got.trips.rule).toBe("trip-column");
      expect(got.kinds).toEqual([]);
    });
  }

  it("nor an order with a long pause in it", () => {
    // Every third order waits 20 minutes after its second line, and so does all that its picker does after it.
    const late = new Map<string, number>();
    const seen = new Map<number, number>();
    const lines = walk({ trips: 60, people: 3 })
      .map((r) => {
        const k = (seen.get(r.trip) ?? 0) + 1;
        seen.set(r.trip, k);
        if (k === 3 && r.trip % 3 === 0) late.set(r.who, (late.get(r.who) ?? 0) + 1_200_000);
        return { ...r, t: r.t + (late.get(r.who) ?? 0) };
      })
      .sort((a, b) => a.t - b.t);
    expect(open(csv(without("Picker"), lines)).tours).toHaveLength(60);
  });

  it("numbers that start again are still cut at the door", () => {
    const lines = walk({ trips: 60, people: 3 });
    expect(open(csv([...without("Picker", "Order"), ["Trip", (r) => `${r.trip % 15}`]], lines)).tours).toHaveLength(60);
  });
});

describe("4. rows without a trip number", () => {
  const lines = walk({ trips: 60, orders: 4, lines: [2, 4], mixed: true });
  for (const [name, each, none] of [["1 in 10 blank", 10, ""], ["1 in 5 blank", 5, ""], ["1 in 10 a dash", 10, "-"], ["1 in 10 NULL", 10, "NULL"]] as const) {
    for (const cols of [STD, without("Order")]) {
      it(`go with the trip their picker is on: ${name}, ${cols.length === 4 ? "with" : "without"} orders`, () => {
        const got = open(csv([...cols, ["Trip", (r, i) => (i % each === 3 ? none : `T${r.trip}`)]], lines));
        near(got, lines);
        expect(doubt(got, "blank-trips")).toMatchObject({ n: Math.floor((lines.length + each - 4) / each), m: 0, example: "Trip" });
        expect(got.kinds).toEqual(["blank-trips"]);
      });
    }
  }

  it("a whole trip without a number is not put with the one before", () => {
    const got = open(csv([...STD, ["Trip", (r) => (r.trip % 3 ? `T${r.trip}` : "")]], lines));
    expect(got.tours).toHaveLength(60);
    expect(doubt(got, "blank-trips")).toMatchObject({ n: 0 });
  });

  it("an order called NULL is no order", () => {
    near(open(csv(but({ Order: (r, i) => (i % 10 === 3 ? "NULL" : `SO-${r.order}`) }), lines)), lines);
  });
});

describe("5. the same rows twice", () => {
  const lines = walk();
  for (const [name, cols] of [["seconds", STD], ["minutes", but(MIN)]] as const) {
    it(`pasted a second time are counted once: ${name}`, () => {
      const once = open(csv(cols, lines));
      const got = open(csv(cols, [...lines, ...lines]));
      expect([got.picks.length, got.walked]).toEqual([once.picks.length, once.walked]);
      expect(doubt(got, "repeated-rows")).toEqual({ kind: "repeated-rows", level: "warn", n: lines.length, m: lines.length * 2 });
      expect(got.kinds).not.toContain("many-left-out");
    });
  }

  it("a few twins are two scans of one line, and pieces scanned one by one are picks", () => {
    const few = lines.flatMap((r, i) => (i % 20 ? [r] : [r, r]));
    expect(open(csv(STD, few)).picks).toHaveLength(few.length);
    const pieces = lines.flatMap((r, i) => Array.from({ length: 1 + (i % 4) }, () => r));
    expect(open(csv(but(MIN), pieces)).picks).toHaveLength(pieces.length);
  });
});

describe("6. rows that were never picked", () => {
  const lines = walk();
  // Forty orders that someone at a desk stamped.
  const desk = lines.slice(0, 200).map((r, i) => ({ ...r, who: "Office", order: 9000 + (i >> 2), a: (i * 5) % 12, b: 1 + ((i * 7) % 24), trip: -1 }));
  const all = [...lines, ...desk].sort((a, b) => a.t - b.t);
  const off = (r: Line) => r.trip < 0;
  for (const [name, yes, no] of [
    ["cancelled", "Y", "N"],
    ["is_void", "1", "0"],
    ["Отменён", "да", "нет"],
    ["Bekor qilingan", "ha", "yo'q"],
    ["Storniert", "x", ""],
    ["是否取消", "是", "否"],
    ["remark", "CANCELLED", ""],
  ]) {
    it(`a column ${name} with ${yes} and ${no || "nothing"}`, () => {
      const got = open(csv([...STD, [name, (r) => (off(r) ? yes : no)]], all));
      expect(got.mapping.rows).toMatchObject({ col: 4, keep: [no] });
      expect(got.picks).toHaveLength(lines.length);
      expect(got.kinds).toEqual(["rows-filtered"]);
    });
  }

  for (const [name, minus] of [["2-", (q: number) => `${q}-`], ["(2)", (q: number) => `(${q})`], ["−2", (q: number) => `−${q}`]] as const) {
    it(`a quantity written ${name} is below zero`, () => {
      const got = open(csv([...STD, ["Qty", (r, i) => (off(r) ? minus(1 + (i % 3)) : String(1 + (i % 3)))]], all));
      expect(got.picks).toHaveLength(lines.length);
      expect(doubt(got, "returns")?.n).toBe(200);
    });
  }

  it("a column where most rows say yes is no cancel flag", () => {
    expect(open(csv([...STD, ["void", (_, i) => (i % 4 ? "Y" : "N")]], lines)).picks).toHaveLength(lines.length);
  });

  it("quantities nobody can read are counted into a doubt", () => {
    const got = open(csv([...STD, ["Qty", (_, i) => (i % 20 ? "2" : "two")]], lines));
    expect(got.kinds).toEqual(["bad-quantities"]);
    expect(doubt(got, "bad-quantities")).toMatchObject({ level: "warn", example: "two" });
  });
});

describe("7. confirmed away from the shelf", () => {
  const spaced = (gap: (i: number) => number) => {
    const at = new Map<string, number>();
    const seen = new Map<string, number>();
    return walk().map((r, i) => {
      const last = at.get(r.who) ?? START;
      const t = last + (seen.get(r.who) === r.trip ? gap(i) : 180) * 1000;
      at.set(r.who, t);
      seen.set(r.who, r.trip);
      return { ...r, t };
    }).sort((a, b) => a.t - b.t);
  };

  it("one scan every 20 seconds, whatever the way between, is a stop", () => {
    expect(doubt(open(csv(STD, spaced(() => 20))), "even-scans")).toEqual({ kind: "even-scans", level: "stop" });
  });

  it("slow picks that hide the walk are not", () => {
    expect(open(csv(STD, walk({ trips: 40, pick: 300 }))).kinds).toEqual([]);
    expect(open(csv(STD, spaced((i) => 40 + ((i * 37) % 60)))).kinds).not.toContain("even-scans");
  });
});

describe("8. a wrong date", () => {
  const DAY = 86_400_000;
  const lines = walk({ trips: 200 });
  const moved = (rows: number[], days: number, from = lines) => from.map((r, i) => (rows.includes(i) ? { ...r, t: r.t + days * DAY } : r));
  for (const [name, rows, days] of [["one row 10 days off", [400], 10], ["one row 25 days off", [400], 25], ["three rows 2 days off", [100, 300, 500], 2], ["2% of the rows a year off", Array.from({ length: 20 }, (_, i) => i * 40), -365]] as const) {
    it(`${name} is left out`, () => {
      const got = open(csv(STD, moved([...rows], days)));
      expect(got.picks).toHaveLength(lines.length - rows.length);
      expect(doubt(got, "stray-dates")?.n).toBe(rows.length);
    });
  }

  it("a short Saturday, a night's tail and a weekend between stay in", () => {
    const friday = lines.map((r) => ({ ...r, t: r.t + 3 * DAY }));
    const saturday = lines.slice(0, lines.length / 5).map((r) => ({ ...r, t: r.t + 4 * DAY }));
    const monday = lines.map((r) => ({ ...r, t: r.t + 6 * DAY }));
    const all = [...friday, ...saturday, ...monday];
    expect(open(csv(STD, all)).picks).toHaveLength(all.length);
    const late = START + DAY - lines[lines.length - 4].t;
    const night = lines.map((r) => ({ ...r, t: r.t + late - 6 * 3_600_000 }));
    expect(open(csv(STD, night)).picks).toHaveLength(night.length);
  });
});

describe("9. a trip handed from one picker to the next", () => {
  it("is one walk, and it says so", () => {
    const size = new Map<number, number>();
    const lines = walk({ trips: 60, orders: 4, lines: [2, 4], mixed: true });
    for (const r of lines) size.set(r.trip, (size.get(r.trip) ?? 0) + 1);
    const seen = new Map<number, number>();
    const relay = lines.map((r) => {
      const k = seen.get(r.trip) ?? 0;
      seen.set(r.trip, k + 1);
      return k < size.get(r.trip)! / 2 ? r : { ...r, who: `${r.who} B` };
    });
    const got = open(csv([...STD, TRIP], relay));
    expect(got.tours).toHaveLength(60);
    expect(got.doubts).toEqual([{ kind: "trips-handed-over", level: "warn", n: 60, example: "Trip" }]);
  });

  it("numbers that every picker counts for himself are not", () => {
    const lines = walk({ trips: 60 });
    const own = new Map<string, number[]>();
    const got = open(csv([...STD, ["Trip", (r) => {
      const mine = own.get(r.who) ?? [];
      own.set(r.who, mine);
      if (!mine.includes(r.trip)) mine.push(r.trip);
      return String(mine.indexOf(r.trip) + 1);
    }]], lines));
    expect(got.tours).toHaveLength(60);
  });
});

describe("10. names of aisles", () => {
  const lines = walk();
  const right = open(csv(STD, lines));
  const named = (aisle: (a: number) => string) => open(csv(but({ Location: (r) => `${aisle(r.a)}-${p2(r.b)}-${r.l}` }), lines));

  for (const [name, aisle, by] of [["01, 03, 05", (a: number) => p2(a * 2 + 1), 2], ["A, C, E", (a: number) => "ACEGIKMOQSUW"[a], 2], ["05, 10, 15", (a: number) => p2(a * 5 + 5), 5]] as const) {
    it(`${name} stand side by side`, () => {
      const got = named(aisle);
      expect([got.floor.layout.aisles, got.walked]).toEqual([12, right.walked]);
      expect(got.doubts).toEqual([{ kind: "aisle-steps", level: "warn", n: by, values: [aisle(0), aisle(1), aisle(2)] }]);
    });
  }

  it("one aisle nobody picked from still stands there", () => {
    const got = named((a) => p2(a < 5 ? a + 1 : a + 2));
    expect(got.floor.layout.aisles).toBe(13);
    expect(got.kinds).toEqual([]);
  });

  it("01L and 01R are two sides of one aisle", () => {
    const got = named((a) => p2(a + 1)).floor;
    const sided = open(csv(but({ Location: (r, i) => `${p2(r.a + 1)}${i % 2 ? "L" : "R"}-${p2(r.b)}-${r.l}` }), lines));
    expect(sided.floor.layout).toEqual(got.layout);
    expect(sided.walked).toBe(right.walked);
    expect(sided.doubts).toEqual([{ kind: "aisle-sides", level: "warn", n: 12, values: ["01L", "01R"] }]);
  });

  it("1-A, 2-B, 1-C: the letters run on through both", () => {
    const got = named((a) => `${(a % 2) + 1}-${"ABCDEFGHIJKL"[a]}`);
    expect([got.floor.layout.aisles, got.walked]).toEqual([12, right.walked]);
  });
});

describe("11. the aisle and the bay, by the clock", () => {
  const code = (first: "a" | "b") => (r: Line) => (first === "a" ? [r.a + 1, r.b, r.l] : [r.b, r.a + 1, r.l]).map(p2).join("-");
  it("bay before aisle in numbers is said", () => {
    expect(open(csv(but({ Location: code("b") }), walk())).kinds).toEqual(["short-aisles"]);
  });
  it("a true floor of many short aisles is not", () => {
    const wide = walk({ size: [10, 30] });
    expect(open(csv(but({ Location: code("a") }), wide)).kinds).toEqual([]);
  });
});

describe("12. a small floor", () => {
  it("orders on one cart are joined where the door is near", () => {
    const lines = walk({ trips: 60, orders: 3, lines: [2, 4], size: [10, 4], door: 2 });
    const got = open(csv(STD, lines), { depot: 2 });
    near(got, lines, 0.03, { depot: 2 });
    expect(got.kinds).toEqual(["two-readings"]);
  });
  it("and stay apart when they are walked apart", () => {
    const got = open(csv(STD, walk({ size: [10, 4], door: 2 })), { depot: 2 });
    expect([got.tours.length, got.kinds]).toEqual([90, []]);
  });
});

describe("15. words for a cart", () => {
  const lines = walk({ trips: 60, orders: 4, lines: [2, 4], mixed: true });
  for (const name of ["Carrito", "Carretilla", "Rolli", "Rollwagen", "Kommissionierwagen", "Wózek", "Araba", "Sepet", "Chariot", "Тележка", "Тара", "Контейнер", "Arava", "小车", "拣货车", "周转箱", "Tote"]) {
    it(name, () => {
      const got = open(csv([...STD, [name, (r) => `C${r.trip}`]], lines));
      expect(got.mapping.tour).toBe(4);
      expect(got.tours).toHaveLength(60);
    });
  }

  it("a column under a strange name that behaves like a cart is named", () => {
    const chained = walk({ trips: 60, orders: 4, lines: [2, 4] });
    const got = open(csv([...STD, ["LPN", (r) => `X${r.trip}`]], chained));
    expect(got.mapping.tour).toBeNull();
    expect(doubt(got, "unused-cart")).toEqual({ kind: "unused-cart", level: "warn", example: "LPN" });
  });

  it("a customer, a shift or a zone is not", () => {
    const got = open(csv([...STD, ["Customer", (r) => `K${r.order % 40}`], ["Shift", (r) => (r.who < "M" ? "1" : "2")], ["Area", (r) => `Z${r.a >> 1}`]], walk()));
    expect(got.kinds).toEqual([]);
  });
});

describe("16. clock times and no dates", () => {
  const lines = walk({ trips: 900, days: 5 });
  const TOD = { Time: (r: Line) => iso(r.t).slice(11) };
  it("the clock goes back where a new day starts, and that is said", () => {
    const got = open(csv(but(TOD), lines));
    expect(new Set(got.picks.map((p) => Math.floor(p.t / 86_400_000))).size).toBe(5);
    expect(got.walked).toBeCloseTo(open(csv(STD, lines)).walked);
    expect(got.doubts).toEqual([{ kind: "no-dates", level: "warn", n: 5 }]);
  });
  it("a file sorted by picker is one day", () => {
    const one = walk().sort((a, b) => (a.who < b.who ? -1 : a.who > b.who ? 1 : a.t - b.t));
    const got = open(csv(but(TOD), one));
    expect(new Set(got.picks.map((p) => Math.floor(p.t / 86_400_000))).size).toBe(1);
    expect(got.kinds).toEqual([]);
  });
});

describe("17. where a pick went", () => {
  for (const [from, to] of [["From Loc", "To Loc"], ["Source", "Dest"], ["Откуда", "Куда"]]) {
    it(`${to} is a place and never an item`, () => {
      const cols: Cells = [...without("Location"), [from, place], [to, (r, i) => (i % 3 ? `STAGE-0${1 + (r.trip % 4)}` : `${"LKJIHG"[i % 6]}-${p2(1 + (i % 24))}-${1 + (i % 4)}`)]];
      const { mapping } = open(csv(cols, walk()));
      expect([mapping.loc, mapping.sku, mapping.tour]).toEqual([3, null, null]);
    });
  }
});

describe("20. sheets of a workbook", () => {
  const xlsx = (sheets: Record<string, string[][]>) => {
    const names = Object.keys(sheets);
    const files: Record<string, Uint8Array> = {
      "xl/workbook.xml": strToU8(`<workbook xmlns:r="r"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
      "xl/_rels/workbook.xml.rels": strToU8(`<Relationships>${names.map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`),
    };
    names.forEach((n, i) => {
      files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(`<worksheet><sheetData>${sheets[n].map((r) => `<row>${r.map((c) => `<c t="inlineStr"><is><t>${c}</t></is></c>`).join("")}</row>`).join("")}</sheetData></worksheet>`);
    });
    return zipSync(files);
  };
  const lines = walk();
  const grid = (ls: Line[]) => [STD.map((c) => c[0]), ...ls.map((r, i) => STD.map((c) => c[1](r, i)))];
  const file = xlsx({ Mon: grid(lines.slice(0, 200)), Tue: grid(lines.slice(200, 300)), Putaway: grid(lines.slice(300)), Notes: [["a", "b"], ["1", "2"]] });

  it("one called Putaway is left out, and named", () => {
    const got = open(file);
    expect(got.picks).toHaveLength(300);
    expect(got.doubts).toContainEqual({ kind: "other-sheets", level: "warn", n: 1, example: "Mon, Tue", values: ["Putaway"] });
  });

  it("a list of names reads those", () => {
    const rows = (sheet: string | string[]) => readTable(file, "x.xlsx", { sheet }).meta.totalRows;
    expect([rows(["Mon"]), rows(["Mon", "Tue"]), rows(["Tue", "Putaway"]), rows("Tue")]).toEqual([200, 100 + 200, lines.length - 200, 100]);
    expect(readTable(file, "x.xlsx", { sheet: ["Mon", "Notes"] }).meta.sheets!.filter((s) => s.read).map((s) => s.name)).toEqual(["Mon"]);
  });

  it("everything beside a sheet for each day is counted once", () => {
    const got = open(xlsx({ All: grid(lines), "Day 1": grid(lines.slice(100, 260)), "Day 2": grid(lines.slice(260)) }));
    expect(got.picks).toHaveLength(lines.length);
    expect(got.kinds).toContain("repeated-rows");
  });
});
