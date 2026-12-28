import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { DEFAULT_FLOOR, type AuditResult, type FloorParams } from "../types";
import { guessColumns, guessLocationPattern, locationValues, prepare, readTable, resultDoubts } from "./index";

/**
 * One shift, exported many ways. Each case here was once read wrong without a
 * word. Every export must give the same trips over the same floor as the
 * plain one, or raise the doubt that says why it can't.
 */

interface Line {
  t: Date;
  who: string;
  order: number;
  a: number;
  b: number;
  l: number;
  sku: string;
  qty: number;
}

const WHO = ["Aziz Umarov", "Timur Saidov", "Dilnoza Karimova", "Lea Martin", "Marco Rossi"];

/** Five people, 12 aisles of 30 bays and 4 levels, one order after another. With `cart`, they go to the door only after so many orders. */
function shift({ start = Date.UTC(2026, 9, 13, 6), orders = 100, gap = 25, seed = 7, cart = 1 } = {}): Line[] {
  let x = seed;
  const rnd = (n: number) => ((x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff) >>> 8) % n;
  const free = WHO.map((_, i) => start + i * 7000);
  const done = WHO.map(() => 0);
  const out: Line[] = [];
  for (let o = 0; o < orders; o++) {
    const w = free.indexOf(Math.min(...free));
    for (let k = 3 + rnd(5); k > 0; k--) {
      free[w] += (gap / 2 + rnd(gap)) * 1000;
      // The first two lines pin the corners of the floor.
      const at = out.length === 0 ? 0 : out.length === 1 ? 1439 : rnd(1440);
      const [a, b, l] = [Math.floor(at / 120), Math.floor((at % 120) / 4) + 1, (at % 4) + 1];
      out.push({ t: new Date(free[w]), who: WHO[w], order: 48210 + o, a, b, l, sku: `SKU-${10000 + at * 7}`, qty: 1 + rnd(6) });
    }
    if (++done[w] % cart === 0) free[w] += 90_000;
  }
  return out.sort((p, q) => +p.t - +q.t);
}

const SHIFT = shift();
const p2 = (n: number) => String(n).padStart(2, "0");
const p3 = (n: number) => String(n).padStart(3, "0");
const A = (a: number) => "ABCDEFGHIJKL"[a];
const iso = (t: Date) => t.toISOString().slice(0, 19).replace("T", " ");
const clock = (t: Date) => t.toISOString().slice(11, 19);
const dmy = (t: Date, s = ".") => `${p2(t.getUTCDate())}${s}${p2(t.getUTCMonth() + 1)}${s}${t.getUTCFullYear()}`;
const place = (r: Line) => `${A(r.a)}-${p2(r.b)}-${r.l}`;

type Cells = [string, (r: Line, i: number) => string][];
const STD: Cells = [["Pick time", (r) => iso(r.t)], ["Picker", (r) => r.who], ["Order", (r) => `SO-${r.order}`], ["Location", place], ["SKU", (r) => r.sku], ["Qty", (r) => String(r.qty)]];
/** The usual columns with some of them written another way. */
const but = (change: Partial<Record<string, (r: Line, i: number) => string>>): Cells => STD.map(([h, f]) => [h, change[h] ?? f]);
const csv = (cols: Cells, rows = SHIFT, sep = ",") => [cols.map((c) => c[0]), ...rows.map((r, i) => cols.map((c) => c[1](r, i)))].map((r) => r.join(sep)).join("\n");

function open(file: string | Uint8Array, floor: Partial<FloorParams> = {}, name = "log.csv") {
  const table = readTable(typeof file === "string" ? strToU8(file) : file, name);
  const guess = guessColumns(table);
  const pattern = guessLocationPattern(locationValues(table, guess.mapping));
  const built = prepare(table, guess.mapping, pattern, { ...DEFAULT_FLOOR, ...floor });
  const { picks, tours } = built;
  /** Each trip as the places it goes to, in order. */
  const walks = tours.map((t) => t.picks.map((p) => `${built.floor.stops[picks[p].loc].aisle}/${built.floor.stops[picks[p].loc].y}`).join(" "));
  const kinds = built.doubts.map((d) => d.kind);
  return { table, ...guess, pattern, ...built, walks, size: [built.floor.layout.aisles, built.floor.bays], kinds };
}

const PLAIN = open(csv(STD));
/** The same trips, over the same floor, in the same order, and nothing to say about it. */
function same(file: string | Uint8Array, kinds: string[] = [], name?: string) {
  const got = open(file, {}, name);
  expect(got.size).toEqual([12, 30]);
  expect(got.walks).toEqual(PLAIN.walks);
  expect(got.kinds).toEqual(kinds);
  return got;
}

it("the plain export", () => {
  expect([PLAIN.picks.length, PLAIN.tours.length, PLAIN.size, PLAIN.doubts]).toEqual([SHIFT.length, 100, [12, 30], []]);
});

describe("1. headers in other languages and in codes", () => {
  const cases: Record<string, string[]> = {
    Polish: ["Data pobrania", "Pracownik", "Zamówienie", "Lokalizacja", "Towar", "Ilość"],
    Italian: ["Data prelievo", "Operatore", "Ordine", "Ubicazione", "Articolo", "Quantità"],
    Kazakh: ["Уақыты", "Қызметкер", "Тапсырыс", "Ұяшық", "Тауар", "Саны"],
    Ukrainian: ["Час відбору", "Працівник", "Замовлення", "Комірка", "Товар", "Кількість"],
    Japanese: ["作業日時", "作業者", "注文番号", "棚番", "品番", "数量"],
    "WMS codes": ["TRNDTE", "USR_ID", "ORDNUM", "SRCLOC", "PRTNUM", "TRNQTY"],
    "short codes": ["DT", "USR", "ORD", "LOCN", "ITM", "QTY"],
  };
  for (const [name, heads] of Object.entries(cases)) {
    it(name, () => {
      const { mapping } = same(csv(STD.map(([, f], i) => [heads[i], f])));
      expect(mapping).toMatchObject({ time: 0, picker: 1, order: 2, loc: 3, sku: 4, qty: 5 });
    });
  }

  it("a name nobody knows is offered by its values, and marked unsure", () => {
    const { mapping, confidence } = same(csv(STD.map(([h, f]) => [{ Picker: "Zorbla", Order: "Quux" }[h] ?? h, f])));
    expect(mapping).toMatchObject({ picker: 1, order: 2 });
    expect(confidence.picker).toBeLessThan(0.6);
    expect(confidence.order).toBeLessThan(0.6);
  });
});

describe("2. values written once for a group", () => {
  const grouped = [...SHIFT].sort((a, b) => a.order - b.order || +a.t - +b.t);
  const first = (i: number) => i === 0 || grouped[i - 1].order !== grouped[i].order;

  it("order and picker on the first line only", () => {
    const got = same(csv(but({ Order: (r, i) => (first(i) ? `SO-${r.order}` : ""), Picker: (r, i) => (first(i) ? r.who : "") }), grouped), ["filled-down"]);
    expect(got.doubts[0]).toMatchObject({ n: SHIFT.length - 100, example: "Picker, Order" });
  });

  it("a column with real gaps is not filled", () => {
    const got = open(csv(but({ Picker: (r, i) => (i % 9 === 4 ? "" : r.who) }), grouped));
    expect(got.kinds).not.toContain("filled-down");
    expect(got.picks.some((p) => p.picker === "")).toBe(true);
  });

  it("merged cells in Excel", () => {
    const cells = grouped.map((r, i) => STD.map(([h, f]) => (h === "Order" && !first(i) ? "" : f(r, i))));
    const merges: string[] = [];
    for (let i = 0, j = 0; i < grouped.length; i = j) {
      for (j = i + 1; j < grouped.length && !first(j); ) j++;
      if (j - i > 1) merges.push(`C${i + 2}:C${j + 1}`);
    }
    same(book([{ name: "Log", rows: [STD.map((c) => c[0]), ...cells], merges }]), [], "a.xlsx");
  });
});

describe("3. what is and isn't a trip", () => {
  const extra = (h: string, f: (r: Line, i: number) => string): Cells => [STD[0], STD[1], [h, f], ...STD.slice(2)];

  it("a wave shared by everyone", () => {
    const got = same(csv(extra("Wave", (r) => `W${Math.floor((r.order - 48210) / 25)}`)), ["trip-column-ignored"]);
    expect(got.mapping.tour).toBeNull();
    expect(got.doubts[0].example).toBe("Wave");
  });

  it("a task number that changes on every row", () => {
    expect(same(csv(extra("Trip", (_, i) => `T${1000 + i}`)), ["trip-column-ignored"]).mapping.tour).toBeNull();
  });

  it("a cart of three orders is still a trip", () => {
    const carts = new Map<string, number>();
    const cartOf = new Map<number, string>();
    const lines = shift({ cart: 3 });
    for (const r of lines) if (!cartOf.has(r.order)) {
      const n = carts.get(r.who) ?? 0;
      carts.set(r.who, n + 1);
      cartOf.set(r.order, `${WHO.indexOf(r.who)}${Math.floor(n / 3)}`);
    }
    const got = open(csv(extra("Cart", (r) => `C${cartOf.get(r.order)}`), lines));
    expect(got.mapping.tour).toBe(2);
    expect(got.tours.length).toBeLessThan(45);
    expect(got.kinds).toEqual([]);
  });

  it("an order number with the line behind it", () => {
    const line = new Map<number, number>();
    const at = SHIFT.map((r) => (line.set(r.order, (line.get(r.order) ?? 0) + 1), line.get(r.order)!));
    expect(same(csv(but({ Order: (r, i) => `SO-${r.order}/${at[i]}` }))).tours.map((t) => t.orders[0]).sort()).toEqual(PLAIN.tours.map((t) => t.orders[0]).sort());
    same(csv(but({ Order: (r, i) => `${r.order}-${at[i]}` })));
  });

  it("order numbers that only look like that are left alone", () => {
    // 26-1034 is a year and a number, SO-1/2 is the second half of an order.
    expect(same(csv(but({ Order: (r) => `${r.order}-${1 + (r.order % 2)}` }))).tours.map((t) => t.orders[0])).toContain("48210-1");
  });
});

describe("4. a slow picker is still on the same order", () => {
  it("six minutes between lines", () => {
    const slow = shift({ gap: 360 });
    const got = open(csv(STD, slow));
    expect(got.tours).toHaveLength(100);
    expect(got.kinds).toEqual([]);
  });

  it("with no order and no trip, a pause does cut", () => {
    const got = open(csv(STD.filter(([h]) => h !== "Order")), { });
    expect(got.tours.length).toBeGreaterThan(4);
  });
});

describe("5. orders picked in turns", () => {
  const turns = SHIFT.slice(0, 200).map((r, i) => ({ ...r, t: new Date(+SHIFT[0].t + i * 30_000 + ((i * 7) % 25) * 1000 + Math.floor(i / 20) * 180_000), who: WHO[i % 2], order: 500 + (Math.floor(i / 20) * 2 + (Math.floor(i / 2) % 2)) * 2 + (i % 2) }));

  it("one picker's A, B, A, B is one walk, and it says so", () => {
    const got = open(csv(STD, turns));
    expect(got.tours).toHaveLength(20);
    expect(got.tours.every((t) => t.orders.length === 2)).toBe(true);
    expect(got.doubts).toEqual([{ kind: "orders-merged", level: "warn", n: 20 }]);
  });

  it("not without names: those could be two people", () => {
    expect(open(csv(STD.filter(([h]) => h !== "Picker"), turns)).tours).toHaveLength(40);
  });
});

describe("6. ties and files with the newest first", () => {
  it("newest first, to the minute", () => {
    const up = open(csv(but({ "Pick time": (r) => iso(r.t).slice(0, 16) })));
    const down = open(csv(but({ "Pick time": (r) => iso(r.t).slice(0, 16) }), [...SHIFT].reverse()));
    expect(up.walks).toEqual(PLAIN.walks);
    expect([...down.walks].sort()).toEqual([...PLAIN.walks].sort());
  });

  it("dates without a clock keep the order of the file and stop", () => {
    const got = open(csv(but({ "Pick time": (r) => dmy(r.t) })));
    expect(got.walks).toEqual(PLAIN.walks);
    expect(got.noClock).toBe(true);
    expect(got.doubts).toMatchObject([{ kind: "no-walk-order", level: "stop" }]);
  });

  it("invented times are never a pause", () => {
    // 700 rows between two lines used to look like more than five minutes.
    const long = Array.from({ length: 800 }, (_, i) => ({ ...SHIFT[i % SHIFT.length], who: i % 799 ? WHO[1] : WHO[0], order: 1 }));
    const got = open(csv(but({ "Pick time": (r) => dmy(r.t) }).filter(([h]) => h !== "Order"), long));
    expect(got.tours).toHaveLength(2);
  });
});

describe("7. midnight", () => {
  const night = shift({ start: Date.UTC(2026, 9, 13, 23, 20) });
  const truth = open(csv(STD, night));

  it("one shift date over both days", () => {
    const got = open(csv([["Date", () => "13.10.2026"], ["Time", (r) => clock(r.t)], ...STD.slice(1)], night));
    expect(got.walks).toEqual(truth.walks);
    expect(got.picks.map((p) => p.t)).toEqual(truth.picks.map((p) => p.t));
    expect(night[night.length - 1].t.getUTCDate()).toBe(14);
  });

  it("not when the file is sorted by something else", () => {
    const byPlace = [...SHIFT].sort((a, b) => (place(a) < place(b) ? -1 : 1));
    const days = new Set(open(csv(STD, byPlace)).picks.map((p) => Math.floor(p.t / 86_400_000)));
    expect(days.size).toBe(1);
  });
});

describe("8. a clock in digits beside a date", () => {
  const two = (time: (t: Date) => string, date = (t: Date) => dmy(t)): Cells => [["Date", (r) => date(r.t)], ["Time", (r) => time(r.t)], ...STD.slice(1)];
  const digits = (t: Date) => clock(t).replace(/:/g, "");

  it("080029", () => same(csv(two(digits, (t) => iso(t).slice(0, 10).replace(/-/g, "")))));
  it("80029, saved as a number", () => same(csv(two((t) => String(Number(digits(t)))))));
  it("08.00.29", () => same(csv(two((t) => clock(t).replace(/:/g, ".")))));
  it("0800", () => {
    const got = open(csv(two((t) => digits(t).slice(0, 4))));
    expect(got.walks).toEqual(PLAIN.walks);
    expect(got.picks[0].t % 60_000).toBe(0);
  });
});

describe("9. the pick, not the paperwork", () => {
  const entered = new Date(Date.UTC(2026, 9, 12, 14));

  it("picked over created, for the time and for the person", () => {
    const got = same(csv([["Created at", (r) => iso(new Date(+entered + (r.order % 7) * 1e6))], ["Created by", (r) => `clerk ${"ab"[r.order % 2]}`], ["User", () => "admin"], ["Picked at", (r) => iso(r.t)], ["Picked by", (r) => r.who], ...STD.slice(2)]));
    expect(got.mapping).toMatchObject({ time: 3, picker: 4 });
  });

  it("picked quantity over ordered quantity", () => {
    const got = same(csv([...STD.slice(0, 5), ["Ordered qty", (r) => String(r.qty + 1)], ["Picked qty", (r) => String(r.qty)]]));
    expect(got.mapping.qty).toBe(6);
  });

  it("an order date does not become the pick date", () => {
    const got = same(csv([["Order date", (r) => dmy(new Date(+entered - (r.order % 3) * 86_400_000))], ["Pick time", (r) => clock(r.t)], ...STD.slice(1)]));
    expect(got.mapping).toMatchObject({ date: null, time: 1 });
  });

  it("a lone creation time is better than nothing", () => {
    expect(open(csv([["Created at", (r) => iso(r.t)], ...STD.slice(1)])).mapping.time).toBe(0);
  });
});

describe("10. more ways to write a time", () => {
  const MON = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
  const PL = "stycznia lutego marca kwietnia maja czerwca lipca sierpnia września października listopada grudnia".split(" ");
  const IT = "gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre".split(" ");
  const [d, m, y] = [(t: Date) => t.getUTCDate(), (t: Date) => t.getUTCMonth(), (t: Date) => t.getUTCFullYear()];
  const ampm = (t: Date) => `${t.getUTCHours() % 12 || 12}:${clock(t).slice(3)} ${t.getUTCHours() < 12 ? "AM" : "PM"}`;
  const cases: Record<string, (t: Date) => string> = {
    "time first": (t) => `${clock(t)} ${dmy(t, "/")}`,
    "weekday first": (t) => `Tue ${dmy(t, "/")} ${clock(t)}`,
    "with at": (t) => `${dmy(t, "/")} at ${clock(t)}`,
    "ISO basic": (t) => `${iso(t).replace(/[-:]/g, "").replace(" ", "T")}Z`,
    Hungarian: (t) => `${y(t)}. ${m(t) + 1}. ${d(t)}. ${clock(t)}`,
    "Java toString": (t) => `Tue ${MON[m(t)]} ${d(t)} ${clock(t)} UZT ${y(t)}`,
    "JavaScript toString": (t) => `Tue ${MON[m(t)]} ${d(t)} ${y(t)} ${clock(t)} GMT+0500 (Uzbekistan Standard Time)`,
    Polish: (t) => `${d(t)} ${PL[m(t)]} ${y(t)} ${clock(t)}`,
    Italian: (t) => `${d(t)} ${IT[m(t)]} ${y(t)} ${clock(t)}`,
    "day first digits": (t) => `${dmy(t, "")}${clock(t).replace(/:/g, "")}`,
    "zone name": (t) => `${iso(t)} Asia/Tashkent`,
  };
  for (const [name, f] of Object.entries(cases)) {
    it(name, () => {
      expect(same(csv(but({ "Pick time": (r) => f(r.t) }))).picks.map((p) => p.t)).toEqual(PLAIN.picks.map((p) => p.t));
    });
  }

  it("AM and PM mean the month comes first", () => {
    // The 5th of October, so that nothing else settles it.
    const early = shift({ start: Date.UTC(2026, 9, 5, 9) });
    const got = open(csv(but({ "Pick time": (r) => `${m(r.t) + 1}/${d(r.t)}/${y(r.t)} ${ampm(r.t)}` }), early));
    expect(new Date(got.picks[0].t).toISOString().slice(0, 10)).toBe("2026-10-05");
    expect(got.timeFormat).toBe("month/day/year");
  });

  it("two styles in one column are said out loud", () => {
    const got = open(csv(but({ "Pick time": (r, i) => (i % 2 ? `${dmy(r.t, "/")} ${clock(r.t)}` : `${m(r.t) + 1}/${d(r.t)}/${y(r.t)} ${clock(r.t)}`) })));
    expect(got.doubts).toMatchObject([{ kind: "mixed-dates", level: "warn" }]);
    expect(got.picks).toHaveLength(SHIFT.length);
  });
});

it('11. ="…" cells', () => {
  const all = STD.map(([h, f]): Cells[number] => [h, (r, i) => `="${f(r, i)}"`]);
  expect(same(csv(all)).picks.map((p) => p.order)).toEqual(PLAIN.picks.map((p) => p.order));
});

describe("12. bay numbers", () => {
  const loc = (f: (r: Line) => string) => csv(but({ Location: f }));
  it("010, 020, 030", () => same(loc((r) => `${A(r.a)}-${p3(r.b * 10)}-${r.l}`)));
  it("in fives", () => same(loc((r) => `${A(r.a)}-${p3(r.b * 5)}-${r.l}`)));
  it("running on through the aisles", () => same(loc((r) => `${A(r.a)}-${p3(r.a * 30 + r.b)}-${r.l}`)));
  it("with the aisle in front: 101, 201", () => same(loc((r) => `${p2(r.a + 1)}-${(r.a + 1) * 100 + r.b}-${r.l}`)));
  it("odd and even bays that face each other are not a step", () => {
    const got = open(loc(place), { oddEvenFacing: true });
    expect(got.size).toEqual([12, 15]);
  });
});

describe("13. codes without separators", () => {
  const loc = (f: (r: Line) => string) => csv(but({ Location: f }));
  it("two buildings: 02I0503", () => {
    const got = open(loc((r) => `${r.a < 6 ? "01" : "02"}${A(r.a % 6)}${p2(r.b)}${p2(r.l)}`));
    expect([got.size, got.walks]).toEqual([[12, 30], PLAIN.walks]);
  });
  it("level before bay: A101", () => same(loc((r) => `${A(r.a)}${r.l}${p2(r.b)}`)));
});

describe("14. one shelf, one spelling", () => {
  it("case and leading zeros", () => {
    const got = same(csv(but({ Location: (r, i) => (i % 5 === 0 ? `${A(r.a).toLowerCase()}-${r.b}-${r.l}` : place(r)) })));
    expect(Object.keys(got.floor.stops)).toHaveLength(Object.keys(PLAIN.floor.stops).length);
    expect(new Set(got.picks.map((p) => p.loc))).toEqual(new Set(Object.keys(got.floor.stops)));
  });

  it("numbers that lost a leading zero", () => same(csv(but({ Location: (r) => String(Number(`${p2(r.a + 1)}${p2(r.b)}${r.l}`)) }))));
});

describe("15. aisles by name", () => {
  const numbered = (skip: number[], paired: boolean) => {
    const got = open(csv(but({ Location: (r) => `${p2(r.a + 1)}-${p2(r.b)}-${r.l}` }), SHIFT.filter((r) => !skip.includes(r.a + 1))), { pairedRacks: paired });
    return (n: number) => Object.entries(got.floor.stops).find(([c]) => c.startsWith(p2(n)))![1].aisle;
  };

  it("a rack without picks does not move the pairs", () => {
    const at = numbered([4], true);
    expect([at(1), at(2), at(3), at(5), at(6), at(11), at(12)]).toEqual([0, 0, 1, 2, 2, 5, 5]);
  });

  it("aisles missing from the log keep their place", () => {
    const at = numbered([3, 4], false);
    expect([at(1), at(2), at(5), at(6)]).toEqual([0, 1, 4, 5]);
  });

  it("no gap for I and O, which nobody uses", () => {
    const got = open(csv(but({ Location: (r) => `${"ABCDEFGHJKLM"[r.a]}-${p2(r.b)}-${r.l}` })));
    expect([got.size, got.walks]).toEqual([[12, 30], PLAIN.walks]);
  });
});

describe("16. parts that are not the aisle, the bay or the level", () => {
  it("bulk and staging places are left out, and counted", () => {
    const got = open(csv(but({ Location: (r, i) => (i % 8 === 7 ? `BULK-${p2(r.b)}-1` : place(r)) })));
    expect(got.size).toEqual([12, 30]);
    expect(got.doubts).toMatchObject([{ kind: "many-left-out", level: "warn" }]);
  });

  it("a zone column about something else", () => {
    const twice = [...SHIFT, ...shift({ seed: 7, start: Date.UTC(2026, 9, 13, 12) })];
    const cols: Cells = [...STD.slice(0, 3), ["Zone", (_, i) => ["North", "South", "East"][(i * 7) % 3]], ["Aisle", (r) => String(r.a + 1)], ["Bay", (r) => String(r.b)], ["Level", (r) => String(r.l)], ...STD.slice(4)];
    expect(open(csv(cols, twice)).size).toEqual([12, 30]);
  });

  it("a check digit pair at the end", () => {
    same(csv(but({ Location: (r) => `${place(r)}-${p2((r.a * 31 + r.b * 17 + r.l * 7) % 97)}` })));
  });

  it("one aisle: A-5-2", () => {
    const got = open(csv(but({ Location: (r) => `A-${r.b}-${r.l}` })));
    expect(got.size).toEqual([1, 30]);
  });

  it("a deep floor stops, dates in the codes are named, plain numbers are doubted", () => {
    expect(open(csv(but({ Location: (r) => `${A(r.a)}-${(r.b * r.b * 7) % 641}-${r.l}` }))).doubts).toContainEqual(expect.objectContaining({ kind: "deep-floor", level: "stop" }));
    expect(open(csv(but({ Location: (r) => `${p2(r.a + 1)}.${p2(r.l)}.20${p2(r.b)}` }))).kinds).toContain("date-locations");
    expect(open(csv(but({ Location: (r) => `LOC${10000 + ((r.a * 7919 + r.b * 104729 + r.l * 1299709) % 89999)}` }))).kinds).toContain("opaque-locations");
  });
});

describe("17. stray quotes", () => {
  const item = (f: (i: number) => string) => csv([...STD.slice(0, 4), ["Item", (_, i) => f(i)], STD[5]]);
  it("one opening quote", () => same(item((i) => (i === 20 ? '"3/4 valve' : "valve"))));
  it("two of them, far apart", () => same(item((i) => (i === 20 || i === 300 ? '"3/4 valve' : "valve"))));
  it("inches at the end", () => same(item((i) => (i % 40 === 3 ? 'pipe 12"' : "valve"))));
});

function book(sheets: { name: string; rows: string[][]; hidden?: boolean; merges?: string[] }[]): Uint8Array {
  const col = (c: number) => String.fromCharCode(65 + c);
  const files: Record<string, Uint8Array> = {
    "xl/workbook.xml": strToU8(`<workbook><sheets>${sheets.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ""} r:id="r${i + 1}"/>`).join("")}</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<Relationships>${sheets.map((_, i) => `<Relationship Id="r${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`),
  };
  sheets.forEach((s, i) => {
    const rows = s.rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => (v === "" ? "" : `<c r="${col(x)}${y + 1}" t="inlineStr"><is><t>${v}</t></is></c>`)).join("")}</row>`).join("");
    const merges = s.merges?.length ? `<mergeCells>${s.merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : "";
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(`<worksheet><sheetData>${rows}</sheetData>${merges}</worksheet>`);
  });
  return zipSync(files);
}

describe("18. workbooks with several sheets", () => {
  const sheet = (rows: Line[]) => [STD.map((c) => c[0]), ...rows.map((r, i) => STD.map((c) => c[1](r, i)))];
  const old = shift({ seed: 99, orders: 200 });
  const items = [["SKU", "Location", "Qty", "Item"], ...Array.from({ length: 900 }, (_, i) => [`SKU-${i}`, `A-${1 + (i % 30)}-1`, "4", "bolt"])];

  it("a longer hidden sheet is left alone", () => {
    const got = same(book([{ name: "Old", rows: sheet(old), hidden: true }, { name: "Log", rows: sheet(SHIFT) }]), [], "a.xlsx");
    expect(got.table.meta.sheets).toEqual([
      { name: "Old", read: false, hidden: true, rows: old.length, log: true },
      { name: "Log", read: true, hidden: false, rows: SHIFT.length, log: true },
    ]);
  });

  it("a longer stock list does not win, and a sheet that is not the first is named", () => {
    const got = same(book([{ name: "Stock", rows: items }, { name: "Log", rows: sheet(SHIFT) }]), ["not-first-sheet"], "a.xlsx");
    expect(got.doubts[0].example).toBe("Log");
  });

  it("one sheet per day is one log, and a copy of a sheet is not a second shift", () => {
    const next = shift({ start: Date.UTC(2026, 9, 14, 6), seed: 3 });
    const got = open(book([{ name: "13", rows: sheet(SHIFT) }, { name: "14", rows: sheet(next) }, { name: "14 copy", rows: sheet(next) }]), {}, "a.xlsx");
    expect(got.picks).toHaveLength(SHIFT.length + next.length);
    expect(got.doubts).toContainEqual({ kind: "sheets-joined", level: "warn", n: 2, example: "13, 14" });
  });

  it("reads the sheet it is asked for", () => {
    const bytes = book([{ name: "A", rows: sheet(SHIFT) }, { name: "B", rows: sheet(old), hidden: true }]);
    const t = readTable(bytes, "a.xlsx", { sheet: "B" });
    expect([t.meta.sheet, t.meta.totalRows]).toEqual(["B", old.length]);
  });
});

describe("19. damaged and unmarked text", () => {
  const ru = csv([["Время отбора", STD[0][1]], ["Сотрудник", (r) => ["Азиз", "Марина", "Тимур", "Нодира", "Ольга"][WHO.indexOf(r.who)]], ["Заказ", STD[2][1]], ["Ячейка", place], ["Товар", STD[4][1]], ["Количество", STD[5][1]]]);

  it("one bad byte in a UTF-8 file", () => {
    const bytes = strToU8(ru);
    bytes[bytes.lastIndexOf(0x53)] = 0xff; // the S of the last SKU
    const got = open(bytes);
    expect(got.table.meta.encoding).toBe("utf-8");
    expect(got.table.headers[0]).toBe("Время отбора");
    expect(got.tours).toHaveLength(100);
  });

  for (const little of [true, false]) {
    it(`Russian UTF-16 ${little ? "LE" : "BE"} without a mark`, () => {
      const bytes = new Uint8Array(ru.length * 2);
      const view = new DataView(bytes.buffer);
      for (let i = 0; i < ru.length; i++) view.setUint16(i * 2, ru.charCodeAt(i), little);
      same(bytes);
    });
  }

  it("zeros at the end and one inside", () => {
    const text = strToU8(csv(STD));
    const bytes = new Uint8Array(text.length + 512);
    bytes.set(text.subarray(0, 5000));
    bytes.set(text.subarray(5000), 5001);
    same(bytes);
  });

  it("Windows-1251 with nothing but lone aisle letters", () => {
    const text = csv(but({ Location: (r) => `${"АБВГДЕЖЗИКЛМ"[r.a]}-${p2(r.b)}-${r.l}` }));
    const bytes = Uint8Array.from([...text].map((c) => (c.charCodeAt(0) > 127 ? c.charCodeAt(0) - 0x410 + 0xc0 : c.charCodeAt(0))));
    const got = same(bytes);
    expect(got.table.meta.encoding).toBe("windows-1251");
    expect(got.floor.aisleNames.join("")).toBe("АБВГДЕЖЗИКЛМ");
  });
});

it("20. returns are left out and counted", () => {
  const got = open(csv(but({ Qty: (r, i) => String(i % 20 === 3 ? -r.qty : r.qty) })));
  const back = SHIFT.filter((_, i) => i % 20 === 3).length;
  expect(got.picks).toHaveLength(SHIFT.length - back);
  expect(got.doubts).toMatchObject([{ kind: "returns", level: "warn", n: back }]);
  expect(got.issues).toEqual([]);
});

describe("other doubts", () => {
  const stops = (cols: Cells, rows = SHIFT) => open(csv(cols, rows)).doubts.filter((d) => d.level === "stop").map((d) => d.kind);
  const without = (...names: string[]) => STD.filter(([h]) => !names.includes(h));

  it("no time, no trips, one endless trip", () => {
    expect(stops(without("Pick time"))).toEqual(["no-time"]);
    expect(open(csv(without("Pick time"))).noClock).toBe(true);
    expect(stops(without("Picker", "Order"))).toEqual(["no-trip-column", "giant-trips", "too-far-for-the-clock"]);
    expect(stops(without("Order"), shift({ orders: 400 }).map((r) => ({ ...r, who: "Aziz" })))).toContain("giant-trips");
  });

  it("every pick its own trip", () => {
    const got = open(csv(but({ Order: (_, i) => `X${i * 13}` })));
    // The clock shows that nobody went to the door between two of them.
    expect(got.doubts).toMatchObject([{ kind: "two-readings", level: "warn", m: SHIFT.length, values: ["orders-chained", "orders"] }]);
    expect(got.tours.length).toBeLessThan(120);
  });

  it("a whole order confirmed at one moment", () => {
    const done = new Map(SHIFT.map((r) => [r.order, r.t]));
    expect(stops(but({ "Pick time": (r) => iso(done.get(r.order)!) }))).toEqual(["no-walk-order"]);
  });

  it("nothing on the floor", () => {
    expect(stops(but({ Location: () => "" }))).toEqual(["nothing-placed"]);
  });

  it("a status with several values, but not a status that is always the same", () => {
    const kinds = (f: (i: number) => string) => open(csv([...STD, ["Status", (_, i) => f(i)]])).doubts;
    expect(kinds((i) => (i % 9 ? "Class 1" : "Class 2"))).toEqual([{ kind: "mixed-rows", level: "warn", n: 2, example: "Status" }]);
    expect(kinds(() => "Picked")).toEqual([]);
  });

  it("a wasted share over 60%", () => {
    const result = (walked: number, best: number) => ({ metres: { walked, best } }) as AuditResult;
    expect(resultDoubts(result(100, 35))).toEqual([{ kind: "high-waste", level: "warn", n: 65 }]);
    expect(resultDoubts(result(100, 45))).toEqual([]);
    expect(resultDoubts(result(0, 0))).toEqual([]);
  });
});
