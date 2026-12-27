import { describe, expect, it } from "vitest";
import { DEFAULT_FLOOR, type Role, type Table } from "../types";
import { guessColumns, guessLocationPattern, locationValues, prepare, readTable } from "./index";
import { matchHeader } from "./words";

const NAMES = ["Aziz", "Marco", "Inès"];
/** Rows that look like a log: each picker takes a cart of three orders, three lines each. */
const VALUE: Record<string, (i: number) => string> = {
  time: (i) => `2026-10-13 06:${String(Math.floor(i / 2) % 60).padStart(2, "0")}:${i % 2 ? "30" : "05"}`,
  date: () => "13.10.2026",
  clock: (i) => `06:${String(i % 60).padStart(2, "0")}:10`,
  picker: (i) => NAMES[Math.floor(i / 9) % 3],
  order: (i) => `SO-${4100 + Math.floor(i / 3)}`,
  tour: (i) => `W${Math.floor(i / 9)}`,
  loc: (i) => `${"ABCDEF"[(i * 5) % 6]}-${((i * 7) % 24) + 1}-${(i % 3) + 1}`,
  sku: (i) => `10${((i * 37) % 53) + 200}`,
  qty: (i) => String((i % 4) + 1),
  status: () => "DONE",
};
const table = (cols: [string, string][], n = 90) =>
  readTable(new TextEncoder().encode([cols.map((c) => c[0]), ...Array.from({ length: n }, (_, i) => cols.map((c) => VALUE[c[1]](i)))].map((r) => r.join(";")).join("\n")), "a.csv");

const check = (cols: [string, string][], n = 90) => {
  const { mapping, confidence } = guessColumns(table(cols, n));
  const want: Partial<Record<Role, number>> = {};
  cols.forEach(([, kind], i) => {
    if (kind !== "status") want[(kind === "clock" ? "time" : kind) as Role] = i;
  });
  const got = Object.fromEntries(Object.entries(mapping).filter(([, v]) => v !== null));
  expect(got).toEqual(want);
  return confidence;
};

describe("guessColumns by name", () => {
  const sets: Record<string, [string, string][]> = {
    "WMS English": [["picked_at", "time"], ["picker", "picker"], ["order_no", "order"], ["location", "loc"], ["sku", "sku"], ["qty", "qty"]],
    "English, camel case, a wave and a status": [["OrderNumber", "order"], ["WaveId", "tour"], ["FromLocation", "loc"], ["ItemCode", "sku"], ["PickedQty", "qty"], ["UserName", "picker"], ["PickTime", "time"], ["Status", "status"]],
    Russian: [["Дата", "date"], ["Время", "clock"], ["Сотрудник", "picker"], ["Номер заказа", "order"], ["Ячейка", "loc"], ["Артикул", "sku"], ["Кол-во", "qty"]],
    "Russian, 1C": [["Номенклатура", "sku"], ["Дата и время", "time"], ["Адрес хранения", "loc"], ["Количество", "qty"], ["Комплектовщик", "picker"], ["Волна", "tour"], ["Заказ клиента", "order"]],
    "Uzbek Latin": [["Sana", "date"], ["Vaqt", "clock"], ["Xodim", "picker"], ["Buyurtma raqami", "order"], ["Yacheyka", "loc"], ["Mahsulot", "sku"], ["Miqdori", "qty"]],
    "Uzbek Cyrillic": [["Сана", "date"], ["Вақт", "clock"], ["Ходим", "picker"], ["Буюртма", "order"], ["Манзил", "loc"], ["Маҳсулот", "sku"], ["Сони", "qty"]],
    Chinese: [["拣货时间", "time"], ["拣货员", "picker"], ["订单号", "order"], ["波次号", "tour"], ["库位", "loc"], ["商品编码", "sku"], ["数量", "qty"]],
    French: [["Heure", "time"], ["Préparateur", "picker"], ["N° commande", "order"], ["Tournée", "tour"], ["Emplacement", "loc"], ["Référence", "sku"], ["Quantité", "qty"]],
    Spanish: [["Fecha", "date"], ["Hora", "clock"], ["Operario", "picker"], ["Pedido", "order"], ["Ubicación", "loc"], ["Artículo", "sku"], ["Cantidad", "qty"]],
    German: [["Zeit", "time"], ["Mitarbeiter", "picker"], ["Auftragsnummer", "order"], ["Lagerplatz", "loc"], ["Artikel-Nr.", "sku"], ["Menge", "qty"]],
    Turkish: [["Tarih", "date"], ["Saat", "clock"], ["Toplayıcı", "picker"], ["Sipariş No", "order"], ["Raf Adresi", "loc"], ["Ürün Kodu", "sku"], ["Miktar", "qty"]],
  };
  for (const [name, cols] of Object.entries(sets)) {
    it(name, () => {
      for (const c of Object.values(check(cols))) expect(c).toBeGreaterThan(0.75);
    });
  }

  it("works on a file of four rows", () => {
    check([["time", "time"], ["user", "picker"], ["order", "order"], ["bin", "loc"], ["item", "sku"], ["qty", "qty"]], 4);
  });

  it("takes the source, not the destination", () => {
    const g = guessColumns(table([["To location", "loc"], ["From location", "loc"], ["time", "time"]]));
    expect(g.mapping.loc).toBe(1);
  });

  it("calls a date header with clock times in it the time column", () => {
    const g = guessColumns(table([["Date", "time"], ["Location", "loc"]]));
    expect(g.mapping).toMatchObject({ time: 0, date: null, loc: 1 });
  });

  it("does not take a name for something it is not", () => {
    expect(matchHeader("Allocation").loc).toBeUndefined();
    expect(guessColumns(table([["time", "time"], ["location", "loc"], ["status", "status"]])).mapping.picker).toBeNull();
  });
});

describe("guessColumns by value", () => {
  it("reads useless header names", () => {
    const c = check([["col1", "qty"], ["col2", "loc"], ["col3", "time"], ["col4", "picker"], ["col5", "order"], ["col6", "sku"]], 300);
    expect(c.time!).toBeGreaterThan(0.7);
    expect(c.loc!).toBeGreaterThan(0.7);
    expect(c.sku!).toBeLessThan(0.7);
  });
  it("is less sure when the values contradict the name", () => {
    const g = guessColumns(table([["time", "picker"], ["location", "loc"], ["x", "time"]]));
    expect(g.mapping.time).toBe(2);
  });
  it("maps nothing but a weak location when there is nothing", () => {
    const g = guessColumns(readTable(new TextEncoder().encode("foo,bar\nhello,world\nhi,there\n"), "a.csv"));
    expect(g.confidence.loc ?? 0).toBeLessThan(0.45);
  });
});

describe("a location spread over several columns", () => {
  const L = "ABCDEFGH";
  const rows = Array.from({ length: 400 }, (_, i) => ({
    time: `2026-10-13 ${String(6 + Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}`,
    picker: NAMES[Math.floor(i / 5) % 3],
    order: `SO-${4100 + Math.floor(i / 5)}`,
    a: L[(i * 5) % 8],
    n: String(((i * 5) % 8) + 1),
    b: String(((i * 7) % 26) + 1),
    l: String(((i * 11) % 4) + 1),
    p: String((i % 2) + 1),
    zone: ["FAST", "SLOW"][(i * 5) % 8 < 3 ? 0 : 1],
    sku: `10${((i * 37) % 53) + 200}`,
    qty: String((i % 7) + 1),
  }));
  type Key = keyof (typeof rows)[number];
  const make = (cols: [string, Key | ((r: (typeof rows)[number]) => string)][], sep = ";") =>
    readTable(new TextEncoder().encode([cols.map((c) => c[0]), ...rows.map((r) => cols.map((c) => (typeof c[1] === "function" ? c[1](r) : r[c[1]])))].map((r) => r.join(sep)).join("\n")), "a.csv");
  const chain = (t: Table) => {
    const g = guessColumns(t);
    const pattern = guessLocationPattern(locationValues(t, g.mapping));
    return { g, pattern, ...prepare(t, g.mapping, pattern, DEFAULT_FLOOR) };
  };

  const files: [string, [string, Key][], [string, Key][]][] = [
    ["English", [["time", "time"], ["user", "picker"], ["order", "order"], ["Aisle", "a"], ["Bay", "b"], ["Level", "l"], ["item", "sku"], ["qty", "qty"]], [["a", "a"], ["b", "b"], ["l", "l"]]],
    ["Russian", [["Дата и время", "time"], ["Сотрудник", "picker"], ["Заказ", "order"], ["Ряд", "n"], ["Секция", "b"], ["Ярус", "l"], ["Место", "p"], ["Артикул", "sku"], ["Кол-во", "qty"]], [["n", "n"], ["b", "b"], ["l", "l"], ["p", "p"]]],
  ];
  for (const [name, cols, parts] of files) {
    it(`${name}: same floor as one column`, () => {
      const split = chain(make(cols));
      const joined = (r: (typeof rows)[number]) => parts.map((p) => r[p[1]]).join("-");
      const at = cols.findIndex((c) => c[1] === parts[0][1]);
      const single = chain(make([...cols.slice(0, at), ["location", joined], ...cols.slice(at + parts.length)]));
      expect(split.g.mapping.loc).toBeNull();
      expect(split.g.mapping.locParts).toEqual(parts.map((_, i) => at + i));
      expect(split.g.confidence.loc).toBeGreaterThan(0.8);
      expect(single.g.mapping.loc).toBe(at);
      expect(single.g.mapping.locParts).toBeUndefined();
      expect(split.issues).toEqual([]);
      expect(split.pattern.roles).toEqual(["aisle", "bay", "level", "slot"].slice(0, parts.length));
      expect(split.pattern).toEqual(single.pattern);
      expect(split.floor).toEqual(single.floor);
      expect(split.picks).toEqual(single.picks);
      expect(split.tours).toEqual(single.tours);
      // The other columns are still found.
      expect(split.g.mapping).toMatchObject({ time: 0, picker: 1, order: 2, sku: at + parts.length, qty: at + parts.length + 1 });
    });
  }

  for (const names of [["Qator", "Seksiya", "Yarus"], ["Қатор", "Секция", "Ярус"], ["巷道", "列", "层"], ["排", "列", "层"], ["Allée", "Travée", "Niveau"], ["Pasillo", "Módulo", "Nivel"], ["Gang", "Regal", "Ebene"], ["Koridor", "Sütun", "Seviye"], ["Проход", "Стеллаж", "Уровень"], ["Номер ряда", "Номер секции", "Полка"], ["Rack", "Bay", "Shelf"], ["AISLE_NO", "BAY_NO", "LEVEL_NO"], ["Ряд", "Место", "Ярус"]]) {
    it(names.join(", "), () => {
      const c = chain(make([["time", "time"], [names[0], "a"], [names[1], "b"], [names[2], "l"], ["qty", "qty"]]));
      expect(new Set(c.g.mapping.locParts)).toEqual(new Set([1, 2, 3]));
      expect(c.issues).toEqual([]);
      expect([c.floor.aisleNames.length, c.floor.bays]).toEqual([8, 26]);
      expect(c.g.mapping).toMatchObject({ time: 0, qty: 4 });
    });
  }

  it("puts parts in walking order whatever the order of the columns", () => {
    const c = chain(make([["Level", "l"], ["Bay", "b"], ["Aisle", "a"], ["time", "time"]]));
    expect(c.g.mapping.locParts).toEqual([2, 1, 0]);
    expect(c.picks[0].loc).toBe("A-1-1");
  });

  it("finds them by value when the headers say nothing", () => {
    for (const aisle of ["a", "n"] as const) {
      const c = chain(make([["c1", "time"], ["c2", "picker"], ["c3", aisle], ["c4", "b"], ["c5", "l"], ["c6", "qty"], ["c7", "sku"]]));
      expect(c.g.mapping).toMatchObject({ time: 0, picker: 1, loc: null, locParts: [2, 3, 4], qty: 5 });
      expect(c.g.confidence.loc!).toBeLessThan(0.8);
    }
  });

  it("one column with whole codes wins over the parts beside it", () => {
    const g = guessColumns(make([["Aisle", "a"], ["Bay", "b"], ["Level", "l"], ["Bin code", (r) => `${r.a}-${r.b}-${r.l}`]]));
    expect(g.mapping.loc).toBe(3);
    expect(g.mapping.locParts).toBeUndefined();
  });

  it("leaves a zone out unless it tells two aisles apart", () => {
    const cols: [string, Key | ((r: (typeof rows)[number]) => string)][] = [["Zone", "zone"], ["Aisle", "a"], ["Bay", "b"], ["Level", "l"]];
    expect(guessColumns(make(cols)).mapping.locParts).toEqual([1, 2, 3]);
    cols[0] = ["Zone", "p"];
    const two = chain(make([["Zone", (r) => `Z${1 + (Number(r.sku) % 2)}`], ...cols.slice(1)]));
    expect(two.g.mapping.locParts).toEqual([0, 1, 2, 3]);
    expect(two.floor.aisleNames).toHaveLength(16);
  });

  it("an aisle with nothing beside it is not enough", () => {
    expect(guessColumns(make([["time", "time"], ["Aisle", "a"], ["Level", "l"]])).mapping.locParts).toBeUndefined();
  });

  it("counts rows with blank and half-blank locations", () => {
    const t = readTable(new TextEncoder().encode("aisle,bay,level,qty\nA,1,1,1\nB,2,1,1\n,,,4\nA,,2,1\nB,3,2,1\n"), "a.csv");
    const c = chain(t);
    expect(c.picks.map((p) => p.loc)).toEqual(["A-1-1", "B-2-1", "B-3-2"]);
    expect(c.issues).toEqual([
      { kind: "empty-location", row: 4, count: 1, example: "4" },
      { kind: "bad-location", row: 5, count: 1, example: "A--2" },
    ]);
  });
});
