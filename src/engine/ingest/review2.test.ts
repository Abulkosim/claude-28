import { strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { DEFAULT_FLOOR, type FloorParams, type TourOptions } from "../types";
import { distance, routeLength } from "../layout";
import { SAMPLE, synthCsv } from "../synth";
import { guessColumns, guessLocationPattern, locationValues, prepare, readTable, rowFit, rowKinds } from "./index";

/**
 * The second review: the file reads fine, but what is a trip, what is a pick
 * and how big the floor is were taken on trust. Every shift here is walked at
 * 1.2 m/s with the way to the door in it, so the true trips are known.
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
function walk({ trips = 90, people = 6, orders = 1, lines = [3, 8], mixed = false, days = 1 }: Walk = {}): Line[] {
  let x = 11;
  const rnd = (n: number) => ((x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff) >>> 8) % n;
  const layout = { aisles: 12, aislePitch: 3.4, crossAisles: [0, 31.2], depotAisle: 0, aisleWidth: 2, crossAisleWidth: 2.4 };
  const door = { aisle: 0, y: 0 };
  const out: Line[] = [];
  let order = 1000;
  for (let d = 0; d < days; d++) {
    const free = Array.from({ length: people }, (_, i) => START + d * 86_400_000 + i * 9000);
    for (let n = 0; n < trips / days; n++) {
      const w = free.indexOf(Math.min(...free));
      const load: { order: number; a: number; b: number; l: number }[] = [];
      for (let o = 0; o < orders; o++, order++) for (let k = lines[0] + rnd(lines[1] - lines[0] + 1); k > 0; k--) load.push({ order, a: rnd(12), b: 1 + rnd(24), l: 1 + rnd(4) });
      if (mixed) load.sort((p, q) => p.a - q.a || p.b - q.b);
      let at = door;
      for (const p of load) {
        const next = { aisle: p.a, y: 1.2 + (p.b - 0.5) * 1.2 };
        free[w] += (distance(layout, at, next) / 1.2 + 8 + rnd(15)) * 1000;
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
  return { table, ...guess, pattern, ...built, walked, kinds: built.doubts.map((d) => d.kind) };
}
const doubt = (got: ReturnType<typeof open>, kind: string) => got.doubts.find((d) => d.kind === kind);

/** What the walk is with the true trips. */
const TRUE = (lines: Line[]) => open(csv([...STD, ["Trip", (r) => `T${r.trip}`]], lines), {}, { rule: "trip-column" });

describe("the walk against the clock", () => {
  const lines = walk();

  it("nothing to say at the right size", () => {
    expect(open(csv(STD, lines)).doubts).toEqual([]);
  });

  it("warns at bays four times as long, stops at ten times, and gives the hours", () => {
    expect(doubt(open(csv(STD, lines), { bayLength: 5 }), "too-far-for-the-clock")).toMatchObject({ level: "warn" });
    const far = doubt(open(csv(STD, lines), { bayLength: 12 }), "too-far-for-the-clock")!;
    expect(far.level).toBe("stop");
    expect(far.n).toBeGreaterThan(far.m! * 7.2);
  });

  it("the sample walks no faster than a person, inside trips and over the door between them", () => {
    const { picks, tours, floor } = open(SAMPLE.csv());
    const stop = (p: number) => floor.stops[picks[p].loc];
    const door = { aisle: floor.layout.depotAisle, y: floor.layout.crossAisles[0] };
    const last = new Map<string, number>();
    let slowest = 0;
    for (const t of tours) {
      const before = last.get(t.picker);
      if (before !== undefined) {
        const way = distance(floor.layout, stop(before), door) + distance(floor.layout, door, stop(t.picks[0]));
        slowest = Math.max(slowest, way / ((t.start - picks[before].t) / 1000));
      }
      for (let i = 1; i < t.picks.length; i++) {
        const s = (picks[t.picks[i]].t - picks[t.picks[i - 1]].t) / 1000;
        slowest = Math.max(slowest, distance(floor.layout, stop(t.picks[i - 1]), stop(t.picks[i])) / s);
      }
      last.set(t.picker, t.picks[t.picks.length - 1]);
    }
    expect(slowest).toBeLessThan(1.3);
  });
});

describe("orders without a trip column", () => {
  it("picked one after another on one cart are one trip, and both readings are named", () => {
    const lines = walk({ trips: 60, orders: 4, lines: [2, 4] });
    const got = open(csv(STD, lines));
    expect(Math.abs(got.tours.length - 60)).toBeLessThanOrEqual(1);
    expect(got.walked / TRUE(lines).walked).toBeCloseTo(1, 1);
    expect(got.doubts).toEqual([{ kind: "two-readings", level: "warn", n: got.tours.length, m: 240, values: ["orders-chained", "orders"] }]);
    expect(got.trips).toMatchObject({ rule: "orders-chained", auto: true, gapMin: null, ordersPerTrip: 4, outside: 0 });
  });

  it("each walked from the door stay apart, and there is nothing to say", () => {
    const got = open(csv(STD, walk()));
    expect(got.tours).toHaveLength(90);
    expect(got.trips.rule).toBe("orders");
    expect(got.kinds).toEqual([]);
  });

  it("are not joined on a floor that is far too big for the times", () => {
    expect(open(csv(STD, walk()), { bayLength: 6 }).tours).toHaveLength(90);
  });

  it("nor among slow picks, where a walk to the door doesn't show", () => {
    let t = 0;
    const slow = walk({ people: 1 }).map((r, i) => ({ ...r, t: START + (t += [60, 420, 180, 300, 120, 240][(i * 5) % 6] * 1000) }));
    expect(open(csv(STD, slow)).tours.length).toBeGreaterThan(85);
  });

  it("without pickers can't be told from trips: a warning, and a stop when they are small", () => {
    const got = open(csv(without("Picker"), walk({ orders: 4, trips: 40 })));
    expect(got.doubts).toEqual([{ kind: "no-picker-column", level: "warn", n: 160 }]);
    expect(doubt(open(csv(without("Picker"), walk({ orders: 8, trips: 40, lines: [1, 1] }))), "no-picker-column")).toMatchObject({ level: "stop" });
  });
});

describe("a trip column", () => {
  const cart: Cells[number] = ["Cart", (r) => `C${WHO.indexOf(r.who)}`];

  for (const [name, orders, trips] of [["three trips a picker", 5, 18], ["two trips a picker", 6, 12], ["a whole shift", 4, 60]] as const) {
    it(`that is the number of the trolley is cut at the door: ${name}`, () => {
      const lines = walk({ trips, orders, mixed: true, lines: [2, 4] });
      const got = open(csv([...STD, cart], lines));
      expect(got.tours).toHaveLength(trips);
      expect(got.walked).toBeCloseTo(TRUE(lines).walked);
      expect(got.doubts).toEqual([{ kind: "two-readings", level: "warn", n: trips, m: 6, values: ["trip-column-pauses", "trip-column"], example: "Cart" }]);
    });
  }

  it("that is a trolley kept for five days, with no orders", () => {
    const lines = walk({ trips: 200, days: 5, lines: [6, 10] });
    const got = open(csv([...without("Order"), cart], lines));
    expect(Math.abs(got.tours.length - 200)).toBeLessThan(8);
    expect(got.kinds).toEqual(["two-readings"]);
  });

  it("with more than 24 orders on each cart is still one", () => {
    const got = open(csv([...STD, ["Cart", (r) => `B${r.trip}`]], walk({ trips: 24, orders: 40, lines: [1, 2], mixed: true })));
    expect([got.tours.length, got.kinds]).toEqual([24, []]);
  });

  it("with real carts of 160 picks is no whole shift", () => {
    const got = open(csv([...without("Order"), ["Trip", (r) => `T${r.trip}`]], walk({ trips: 12, lines: [155, 165], mixed: true })));
    expect(got.trips.picksPerTrip).toBeGreaterThan(150);
    expect(got.kinds).toEqual([]);
  });

  it("whose trips last more than two hours is a shift", () => {
    const slow = walk({ trips: 6, lines: [60, 70] }).map((r) => ({ ...r, t: START + (r.t - START) * 5 }));
    const got = open(csv([...STD, ["Trip", (r) => `T${r.trip}`]], slow), {}, { rule: "trip-column" });
    expect(got.kinds[0]).toBe("long-trips");
    expect(got.trips.outside).toBe(1);
  });

  it("is judged on the whole file, however it is sorted", () => {
    const lines = walk({ trips: 2500, people: 6, days: 5, orders: 2, lines: [1, 3], mixed: true }).sort((p, q) => (place(p) < place(q) ? -1 : 1));
    expect(lines.length).toBeGreaterThan(8000);
    const got = open(csv([...STD, ["Trip", (r) => `T${r.trip}`]], lines));
    expect(got.tours).toHaveLength(2500);
    expect(got.kinds).toEqual([]);
  });

  it("goes from one person to the next, and is still a trip column", () => {
    const got = open(csv([...STD, ["Cart", (r) => `C${r.trip % 11}`]], walk({ orders: 3, lines: [2, 4], mixed: true })));
    expect(got.mapping.tour).toBe(4);
    expect(got.tours).toHaveLength(90);
  });

  it("says truly why it is not used", () => {
    const why = (f: (r: Line, i: number) => string) => doubt(open(csv([...STD, ["Item", (r) => `SKU-${r.a}${r.b}${r.l}`], ["Batch", f]], walk({ lines: [4, 8] }))), "trip-column-ignored")?.reason;
    expect(why((_, i) => `T${i}`)).toBe("per-row");
    expect(why((r) => `W${new Date(r.t).getUTCHours()}`)).toBe("shared");
    expect(why((r) => `LOT${(r.a * 7 + r.b) % 40}`)).toBe("splits-orders");
  });

  it("with one pick a trip is a warning, not a stop", () => {
    const got = open(csv([...STD, ["Trip", (r) => `T${r.trip}`]], walk({ trips: 120, lines: [1, 1] })));
    expect(got.doubts).toEqual([{ kind: "one-pick-trips", level: "warn", n: 120, m: 120 }]);
  });
});

describe("the rule for trips", () => {
  const lines = walk({ trips: 40, orders: 3, lines: [2, 4], mixed: true });
  const file = csv([...STD, ["Trip", (r) => `T${r.trip}`]], lines);

  it("can be any that the log has columns for, and the summary counts them all", () => {
    const { choices } = open(file).trips;
    expect(choices.map((c) => c.rule)).toEqual(["trip-column", "trip-column-pauses", "orders", "orders-chained", "pauses"]);
    for (const { rule, trips } of choices) {
      const got = open(file, {}, { rule });
      expect(got.trips).toMatchObject({ rule, trips, auto: false });
      expect(got.tours).toHaveLength(trips);
      expect(got.kinds).not.toContain("two-readings");
      expect(got.tours.flatMap((t) => t.picks).sort((a, b) => a - b)).toEqual(got.picks.map((_, i) => i));
    }
    expect(choices[0].trips).toBe(40);
    expect(choices[2].trips).toBe(120);
  });

  it("falls back to a guess when the log has no column for it", () => {
    expect(open(csv(without("Order"), lines), {}, { rule: "orders" }).trips).toMatchObject({ rule: "pauses", auto: true, gapMin: 5 });
  });

  it("takes the pause from the person", () => {
    const one = open(file, {}, { rule: "pauses", gapMin: 1 });
    const ten = open(file, {}, { rule: "pauses", gapMin: 10 });
    expect(one.tours.length).toBeGreaterThan(ten.tours.length);
    expect(ten.trips.gapMin).toBe(10);
  });

  it("has no minutes without a time of day", () => {
    expect(open(csv([["Date", (r) => iso(r.t).slice(0, 10)], ...without("Time")], lines)).trips.minutesPerTrip).toBeNull();
  });
});

describe("times that are not from the shelf", () => {
  const late = (share: number) => {
    const lines = walk();
    const end = new Map(lines.map((r) => [r.trip, r.t]));
    return open(csv(but({ Time: (r) => iso(r.trip % 100 < share * 100 ? end.get(r.trip)! : r.t) }), lines)).doubts;
  };

  it("a third of the trips confirmed at the end is a warning, more is a stop", () => {
    expect(late(0.3)).toMatchObject([{ kind: "scanned-later", level: "warn" }]);
    expect(late(0.42)).toMatchObject([{ kind: "scanned-later", level: "stop" }]);
  });

  it("two bursts a trip", () => {
    const lines = walk();
    const seen = new Map<number, number>();
    const first = new Map<number, number>();
    for (const r of lines) if (!first.has(r.trip)) first.set(r.trip, r.t);
    const burst = (r: Line) => {
      const k = seen.get(r.trip) ?? 0;
      seen.set(r.trip, k + 1);
      return iso(first.get(r.trip)! + (k < 3 ? 0 : 60_000));
    };
    expect(open(csv(but({ Time: burst }), lines)).doubts).toMatchObject([{ kind: "scanned-later", level: "stop" }]);
  });

  it("times to the minute are fine, and it says that they are to the minute", () => {
    expect(open(csv(but({ Time: (r) => iso(r.t).slice(0, 16) }), walk())).kinds).toEqual(["minute-times"]);
  });
});

describe("rows", () => {
  const lines = walk();

  it("one row with a date ten years back is left out", () => {
    const got = open(csv(but({ Time: (r, i) => (i === 50 ? iso(r.t).replace("2026", "2016") : iso(r.t)) }), lines));
    expect(got.doubts).toEqual([{ kind: "stray-dates", level: "warn", n: 1, example: "2016-10-13" }]);
    expect(got.picks).toHaveLength(lines.length - 1);
  });

  it("a log of two seasons keeps both", () => {
    const got = open(csv(but({ Time: (r) => (r.trip < 40 ? iso(r.t).replace("2026", "2025") : iso(r.t)) }), lines));
    expect(got.picks).toHaveLength(lines.length);
    expect(got.kinds).not.toContain("stray-dates");
  });

  it("all quantities below zero are picks, a few are returns", () => {
    const all = open(csv([...STD, ["Qty", () => "-2"]], lines));
    expect(all.doubts).toEqual([{ kind: "negative-quantities", level: "warn", n: lines.length, m: lines.length }]);
    expect(all.picks.every((p) => p.qty === 2)).toBe(true);
    expect(open(csv([...STD, ["Qty", (_, i) => (i % 40 ? "2" : "-2")]], lines)).kinds).toEqual(["returns"]);
  });

  const TYPES = ["PICK", "PUTAWAY", "PICK", "COUNT", "PICK", "REPLEN"];
  const typed = (name: string, words = TYPES) => open(csv([...STD, [name, (r) => words[r.trip % 6]]], lines));

  it("only the picks of a transaction log are counted, and it says which", () => {
    for (const name of ["Transaction type", "Movement", "Process"]) {
      const got = typed(name);
      expect(got.mapping.rows).toEqual({ col: 4, keep: ["PICK"] });
      expect(got.tours).toHaveLength(45);
      expect(got.doubts).toEqual([{ kind: "rows-filtered", level: "warn", n: lines.length - got.picks.length, m: lines.length, example: name, values: ["PICK"] }]);
    }
  });

  it("in other languages", () => {
    expect(typed("Операция", ["Отбор", "Размещение", "Отбор", "Инвентаризация", "Отбор", "Пополнение"]).mapping.rows?.keep).toEqual(["Отбор"]);
    expect(typed("类型", ["拣货", "上架", "拣货", "盘点", "拣货", "补货"]).mapping.rows?.keep).toEqual(["拣货"]);
  });

  it("cancelled lines go, short ones stay", () => {
    expect(typed("Status", ["Picked", "Cancelled", "Picked", "Short", "Picked", "Not picked"]).mapping.rows?.keep.sort()).toEqual(["Picked", "Short"]);
  });

  it("when the words say nothing, every row stays and the person can choose", () => {
    const got = typed("Type", ["ZX1", "ZX2", "ZX1", "ZX3", "ZX1", "ZX2"]);
    expect(got.mapping.rows).toBeUndefined();
    expect(got.kinds).toEqual(["mixed-rows"]);
    const [kinds] = rowKinds(got.table, got.mapping);
    expect(kinds).toMatchObject({ col: 4, header: "Type" });
    expect(kinds.values.map((v) => [v.value, v.pick])).toEqual([["ZX1", false], ["ZX2", false], ["ZX3", false]]);
    const chosen = prepare(got.table, { ...got.mapping, rows: { col: 4, keep: ["ZX1"] } }, got.pattern, DEFAULT_FLOOR);
    expect(chosen.picks).toHaveLength(kinds.values[0].count);
    // And back to all of them.
    expect(prepare(got.table, { ...got.mapping, rows: null }, got.pattern, DEFAULT_FLOOR).picks).toHaveLength(lines.length);
  });

  it("order and picker on the first line only, with one picker following himself", () => {
    const sorted = walk({ people: 2 }).sort((p, q) => p.trip - q.trip || p.t - q.t);
    const first = (f: (r: Line) => string) => (r: Line, i: number) => (i && sorted[i - 1].trip === r.trip ? "" : f(r));
    const got = open(csv(but({ Picker: first((r) => r.who), Order: first((r) => `SO-${r.order}`) }), sorted));
    expect(got.picks.every((p) => p.picker && p.order)).toBe(true);
    expect(got.tours).toHaveLength(90);
  });

  it("no header at all, when the columns are plain to see", () => {
    const got = open(csv(STD, lines).split("\n").slice(1).join("\n"));
    expect(got.table.meta.headerRow).toBe(-1);
    expect(got.table.headers[0]).toBe("Column 1");
    expect(got.picks).toHaveLength(lines.length);
    expect(got.picks[0].row).toBe(1);
    expect(got.kinds).toEqual(["no-header"]);
    expect(() => open(Array.from({ length: 30 }, (_, i) => `${i},${i * 3}`).join("\n"))).toThrow("no-header");
  });
});

describe("text", () => {
  // "拣货时间,拣货员,订单号,库位,数量" and names with rare characters, in GBK as Excel in China saves it.
  const HEAD = [0xbc, 0xf0, 0xbb, 0xf5, 0xca, 0xb1, 0xbc, 0xe4, 0x2c, 0xbc, 0xf0, 0xbb, 0xf5, 0xd4, 0xb1, 0x2c, 0xb6, 0xa9, 0xb5, 0xa5, 0xba, 0xc5, 0x2c, 0xbf, 0xe2, 0xce, 0xbb, 0x0a];
  const NAMES = [[0xf4, 0xc3, 0xe6, 0xba], [0xe7, 0xf7, 0xe8, 0xaa], [0xf6, 0xce, 0xe5, 0xfb]];

  it("GBK is Chinese, also with rare characters in the names", () => {
    const bytes = [...HEAD];
    for (const r of walk()) bytes.push(...strToU8(`${iso(r.t)},`), ...NAMES[WHO.indexOf(r.who) % 3], ...strToU8(`,SO-${r.order},${place(r)}\n`));
    const got = open(Uint8Array.from(bytes));
    expect(got.table.headers).toEqual(["拣货时间", "拣货员", "订单号", "库位"]);
    expect(got.mapping).toMatchObject({ time: 0, picker: 1, order: 2, loc: 3 });
  });
});

describe("the floor", () => {
  const lines = walk();

  it("two floors side by side are named", () => {
    const got = open(csv(but({ Location: (r) => `${1 + (r.trip % 2)}F-${place(r)}` }), lines));
    expect(doubt(got, "several-floors")).toMatchObject({ level: "warn", n: 2, values: ["1F", "2F"] });
    expect(doubt(open(csv(but({ Location: (r) => `${r.a < 6 ? "N" : "S"}-${place(r)}` }), lines)), "several-floors")).toBeUndefined();
  });

  it("the same aisle numbers in every zone, with the zone in its own column", () => {
    const cols: Cells = [...but({ Location: (r) => `${p2((r.a % 4) + 1)}-${p2(r.b)}-${r.l}` }), ["Zone", (r) => "NMS"[Math.floor(r.a / 4)]]];
    const got = open(csv(cols, lines));
    expect(doubt(got, "zone-left-out")).toEqual({ kind: "zone-left-out", level: "warn", example: "Zone" });
    // The way to put it right: the zone as a part of the location.
    const mapping = { ...got.mapping, loc: null, locParts: [4, 3] };
    const pattern = guessLocationPattern(locationValues(got.table, mapping));
    expect(pattern.roles).toEqual(["zone", "aisle", "bay", "level"]);
    const whole = prepare(got.table, mapping, pattern, DEFAULT_FLOOR);
    expect(whole.floor.layout.aisles).toBe(12);
    expect(whole.doubts.map((d) => d.kind)).not.toContain("zone-left-out");
  });

  it("the bay before the aisle", () => {
    expect(doubt(open(csv(but({ Location: (r) => `${p2(r.b)}-${"ABCDEFGHIJKL"[r.a]}-${r.l}` }), lines)), "short-aisles")).toMatchObject({ n: 24, m: 12 });
  });

  it("many short aisles behind a fixed prefix are fine", () => {
    const text = synthCsv({ aisles: 20, bays: 10, orders: 300 });
    const table = readTable(strToU8(text), "x.csv");
    const loc = guessColumns(table).mapping.loc!;
    const wh = [table.headers, ...table.rows.map((r) => r.map((c, i) => (i === loc ? `WH1-${c}` : c)))].map((r) => r.join(",")).join("\n");
    expect(open(wh).kinds).not.toContain("short-aisles");
  });

  it("a big floor with a small log is no wonder", () => {
    const big = walk({ trips: 60 }).map((r, i) => ({ ...r, a: (i * 7) % 60, b: 1 + ((i * 13) % 80) }));
    expect(open(csv(but({ Location: (r) => `${p2(r.a + 1)}-${p2(r.b)}-${r.l}` }), big)).kinds).not.toContain("sparse-floor");
  });

  it("the share of rows that fit counts a bad code as often as it is written", () => {
    const got = open(csv(but({ Location: (r, i) => (i % 3 ? "DOCK" : place(r)) }), lines));
    expect(got.pattern.fit).toBeGreaterThan(0.9);
    expect(got.pattern.rowFit).toBeCloseTo(1 / 3, 1);
    expect(rowFit(["A-1-1", "DOCK", "", "DOCK"], got.pattern)).toBeCloseTo(1 / 3);
  });
});
