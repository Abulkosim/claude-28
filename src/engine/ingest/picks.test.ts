import { describe, expect, it } from "vitest";
import type { ColumnMapping, Table } from "../types";
import { buildPicks, guessColumns, readTable } from "./index";
import { parseQuantities } from "./quantity";
import { TimeReader } from "./time";

const at = (s: string) => Date.parse(`${s}Z`);
const none: ColumnMapping = { time: null, date: null, picker: null, order: null, tour: null, loc: null, sku: null, qty: null };
const table = (headers: string[], rows: string[][], headerRow = 0): Table => ({ headers, rows, meta: { format: "csv", delimiter: ",", headerRow, totalRows: rows.length } });
/** Reads one time column, each row at a valid location. */
const times = (values: string[]) => {
  const b = buildPicks(table(["t", "l"], values.map((v) => [v, "A-1-1"])), { ...none, time: 0, loc: 1 });
  return { t: b.picks.map((p) => p.t), f: b.timeFormat, issues: b.issues };
};

describe("timestamps", () => {
  const T = at("2026-10-13T06:05:12");
  const M = at("2026-10-13T06:05:00");
  const cases: [string, number, string][] = [
    ["2026-10-13T06:05:12", T, "year-month-day"],
    ["2026-10-13 06:05:12", T, "year-month-day"],
    ["2026-10-13 06:05", M, "year-month-day"],
    ["2026-10-13T06:05:12.345Z", T + 345, "year-month-day"],
    ["2026-10-13T06:05:12+05:00", T, "year-month-day"],
    ["2026-10-13 06:05:12 +0500", T, "year-month-day"],
    ["2026-10-13 06:05:12 UTC", T, "year-month-day"],
    ["2026-10-13T06:05:12+05:00[Asia/Tashkent]", T, "year-month-day"],
    ["2026/10/13 6:05:12", T, "year/month/day"],
    ["2026年10月13日 06:05:12", T, "year-month-day"],
    ["13.10.2026 06:05:12", T, "day.month.year"],
    ["13.10.2026 6:05", M, "day.month.year"],
    ["13.10.26 06:05", M, "day.month.year"],
    ["13/10/2026 06:05:12", T, "day/month/year"],
    ["10/13/2026 06:05:12", T, "month/day/year"],
    ["10/13/2026 6:05:12 AM", T, "month/day/year"],
    ["10/13/26, 6:05 a.m.", M, "month/day/year"],
    ["13-OCT-2026 06:05:12", T, "date with the month as a word"],
    ["Oct 13, 2026 6:05:12 AM", T, "date with the month as a word"],
    ["Tue, 13 Oct 2026 06:05:12 GMT", T, "date with the month as a word"],
    ["13 октября 2026 06:05", M, "date with the month as a word"],
    [String(T / 1000), T, "Unix seconds"],
    [String(T), T, "Unix milliseconds"],
    ["46308.2536111111", T, "Excel day numbers"],
    ["46308,2536111111", T, "Excel day numbers"],
    ["20261013060512", T, "yearmonthday, no separators"],
    ["20261013 060512", T, "yearmonthday, no separators"],
  ];
  for (const [text, t, label] of cases) it(text, () => expect(times([text])).toEqual({ t: [t], f: label, issues: [] }));

  it("reads PM, noon and midnight", () => {
    expect(times(["10/13/2026 12:00 AM", "10/13/2026 12:30 PM", "10/13/2026 1:05:09 PM"]).t).toEqual([at("2026-10-13T00:00:00"), at("2026-10-13T12:30:00"), at("2026-10-13T13:05:09")]);
    expect(times(["2026/10/13 下午2:05"]).t).toEqual([at("2026-10-13T14:05:00")]);
  });

  it("decides day or month first from the whole column", () => {
    expect(times(["01/02/2026 06:00", "03/02/2026 06:00", "13/02/2026 06:00"])).toMatchObject({ t: [at("2026-02-01T06:00:00"), at("2026-02-03T06:00:00"), at("2026-02-13T06:00:00")], f: "day/month/year" });
    expect(times(["01/02/2026 06:00", "02/13/2026 06:00"])).toMatchObject({ t: [at("2026-01-02T06:00:00"), at("2026-02-13T06:00:00")], f: "month/day/year" });
    expect(times(["01/02/2026 06:00"])).toMatchObject({ t: [at("2026-02-01T06:00:00")], f: "day/month/year (assumed)" });
  });

  it("does not read a decimal or an impossible date as a time", () => {
    const r = new TimeReader([]);
    for (const s of ["12.50", "31.02.2026 06:00", "2026-13-01", "25:00", "06:61", "A-12-3", "hello", "7"]) expect(r.read(s), s).toBe(false);
  });

  it("leaves out rows with a bad time and says so", () => {
    const b = times(["13.10.2026 06:00", "soon", "", "13.10.2026 06:01"]);
    expect(b.t).toHaveLength(2);
    expect(b.issues).toEqual([{ kind: "bad-time", row: 3, count: 2, example: "soon" }]);
  });

  it("joins a date column and a time column", () => {
    const m = { ...none, date: 0, time: 1, loc: 2 };
    const go = (d: string, t: string) => buildPicks(table(["d", "t", "l"], [[d, t, "A-1"]]), m);
    expect(go("13.10.2026", "06:05:12")).toMatchObject({ picks: [{ t: T }], timeFormat: "day.month.year" });
    expect(go("2026-10-13 00:00:00", "06:05:12").picks[0].t).toBe(T);
    expect(go("13.10.2026 0:00:00", "30.12.1899 6:05:12").picks[0].t).toBe(T);
    expect(go("46308", "0.2536111111").picks[0].t).toBe(T);
    expect(go("20261013", "060512").picks[0].t).toBe(T);
    expect(go("20261013", "60512").picks[0].t).toBe(T);
  });

  it("maps and joins them from the guess too", () => {
    const t = readTable(new TextEncoder().encode("Дата;Время;Ячейка\n13.10.2026;06:05:12;A-1-1\n13.10.2026;06:06:00;A-2-1\n"), "a.csv");
    const g = guessColumns(t);
    expect(g.mapping).toMatchObject({ date: 0, time: 1, loc: 2 });
    expect(buildPicks(t, g.mapping).picks[0].t).toBe(T);
  });

  it("carries a night shift with bare clock times over midnight, for each picker", () => {
    const rows = [["23:58", "a"], ["23:59", "b"], ["00:01", "a"], ["00:02", "b"], ["05:00", "a"]];
    const b = buildPicks(table(["t", "p", "l"], rows.map((r) => [...r, "A-1"])), { ...none, time: 0, picker: 1, loc: 2 });
    const min = b.picks.map((p) => p.t / 60000);
    expect(min).toEqual([1438, 1439, 1441, 1442, 1740]);
    expect(b.timeFormat).toBe("time only, no date");
  });

  it("dates with no clock keep the order of the file", () => {
    const b = buildPicks(table(["d", "l"], [["13.10.2026", "A-1"], ["13.10.2026", "A-2"], ["14.10.2026", "A-3"]]), { ...none, date: 0, loc: 1 });
    expect(b.picks.map((p) => p.t)).toEqual([at("2026-10-13T00:00:00"), at("2026-10-13T00:00:01"), at("2026-10-14T00:00:00")]);
  });
});

describe("quantities", () => {
  it("reads decimal commas, thousands and units", () => {
    expect(parseQuantities(["1,5", "2", "0,25"])).toEqual([1.5, 2, 0.25]);
    expect(parseQuantities(["1 200", "1\u00a0200,5", "3"])).toEqual([1200, 1200.5, 3]);
    expect(parseQuantities(["1.200,50", "1,200.50"])).toEqual([1200.5, 1200.5]);
    expect(parseQuantities(["4 шт", "x", ""])).toEqual([4, NaN, NaN]);
  });
  it("1,000 is one in a 1C export and a thousand beside plain numbers", () => {
    expect(parseQuantities(["1,000", "12,000"])).toEqual([1, 12]);
    expect(parseQuantities(["1,000", "12"])).toEqual([1000, 12]);
    expect(parseQuantities(["1,234,567"])).toEqual([1234567]);
  });
});

describe("buildPicks", () => {
  it("needs only a location", () => {
    const b = buildPicks(table(["l"], [["A-1"], [""], [" A-2 "]], 3), { ...none, loc: 0 });
    expect(b).toEqual({
      picks: [
        { row: 5, t: 0, picker: "", order: "", tour: "", loc: "A-1", sku: "", qty: 1 },
        { row: 7, t: 1000, picker: "", order: "", tour: "", loc: "A-2", sku: "", qty: 1 },
      ],
      issues: [],
      timeFormat: null,
      clock: false,
      left: { filtered: 0, returns: { count: 0, example: "" }, stray: { count: 0, example: "" }, flipped: 0, copies: 0 },
    });
  });

  it("counts what it could not use, with the first example", () => {
    const rows = [["06:00", "A-1", "1"], ["06:01", "", "1"], ["06:02", "A-2", "many"], ["06:03", "A-3"], ["06:04", "A-4", ""], ["06:05"], ["", "", ""], ["06:06", " ", "2"], ["06:07", "A-5", "-3"]];
    const b = buildPicks(table(["t", "l", "q"], rows), { ...none, time: 0, loc: 1, qty: 2 });
    expect(b.picks.map((p) => [p.loc, p.qty])).toEqual([["A-1", 1], ["A-2", 1], ["A-3", 1], ["A-4", 1]]);
    expect(b.issues).toEqual([
      { kind: "empty-location", row: 3, count: 2, example: "06:01 1" },
      { kind: "bad-quantity", row: 4, count: 1, example: "many" },
      { kind: "short-row", row: 5, count: 2, example: "06:03,A-3" },
    ]);
  });

  it("warns when a column it uses has a twin", () => {
    const b = buildPicks(table(["loc", "x", "loc"], [["A-1", "", "B-1"]]), { ...none, loc: 0 });
    expect(b.issues).toEqual([{ kind: "duplicate-header", row: 1, count: 1, example: "loc" }]);
  });
});
