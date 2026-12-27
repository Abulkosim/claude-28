import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SHAPES } from "../../../tests/fixtures/shapes";
import { audit } from "../audit";
import { synthFloor } from "../synth";
import { DEFAULT_FLOOR, DEFAULT_PARAMS } from "../types";
import { guessColumns, guessLocationPattern, locationValues, prepare, ReadError, readTable } from "./index";

const bytes = (name: string) => new Uint8Array(readFileSync(new URL(`../../../tests/fixtures/${name}`, import.meta.url)));

function chain(name: keyof typeof SHAPES) {
  const table = readTable(bytes(name), name);
  const guess = guessColumns(table);
  const pattern = guessLocationPattern(locationValues(table, guess.mapping));
  const ready = prepare(table, guess.mapping, pattern, synthFloor(SHAPES[name].synth));
  expect(ready.issues).toEqual([]);
  expect(ready.floor.unknown).toEqual([]);
  expect(pattern.fit).toBe(1);
  for (const c of Object.values(guess.confidence)) expect(c).toBeGreaterThan(0.75);
  const { layout } = ready.floor;
  return {
    ...ready,
    table,
    guess,
    pattern,
    shape: {
      picks: ready.picks.length,
      trips: ready.tours.length,
      pickers: new Set(ready.picks.map((p) => p.picker)).size,
      aisles: layout.aisles,
      bays: ready.floor.bays,
      blocks: layout.crossAisles.length - 1,
    },
  };
}

describe("fixture files, bytes to trips", () => {
  it("sklad-smena.csv", () => {
    const f = chain("sklad-smena.csv");
    expect(f.table.meta).toMatchObject({ encoding: "windows-1251", delimiter: ";", headerRow: 2 });
    expect(f.guess.mapping).toEqual({ time: 0, picker: 1, order: 2, loc: 3, sku: 4, qty: 6, date: null, tour: null });
    expect(f.pattern.roles).toEqual(["aisle", "bay", "level"]);
    expect(f.timeFormat).toBe("day.month.year");
    expect(f.shape).toEqual({ picks: 2431, trips: 495, pickers: 6, aisles: 14, bays: 36, blocks: 2 });
    expect(f.picks[0].picker).toMatch(/^[А-Я][а-я]+$/);
    // "3,000" is three pieces. The report's own total agrees.
    const text = new TextDecoder("windows-1251").decode(bytes("sklad-smena.csv"));
    const total = Number(/Итого;+(\d+),000/.exec(text)![1]);
    expect(f.picks.reduce((n, p) => n + p.qty, 0)).toBe(total);
  });

  it("wave-export.xlsx", () => {
    const f = chain("wave-export.xlsx");
    expect(f.table.meta).toMatchObject({ format: "xlsx", sheet: "Picks", headerRow: 2 });
    expect(f.guess.mapping).toEqual({ time: 0, tour: 1, picker: 2, order: 3, loc: 4, sku: 5, qty: 6, date: null });
    expect(f.shape).toEqual({ picks: 2949, trips: 149, pickers: 7, aisles: 9, bays: 28, blocks: 1 });
    expect(f.floor.aisleNames[0]).toBe("A/B");
    expect(f.tours.filter((t) => t.orders.length === 4).length).toBe(148);
    expect(new Date(f.picks[0].t).toISOString()).toBe("2026-10-15T06:01:46.000Z");
    expect(f.picks[0].row).toBe(4);
  });

  it("split-columns.csv", () => {
    const f = chain("split-columns.csv");
    expect(f.table.meta).toMatchObject({ format: "tsv", delimiter: "\t" });
    expect(f.guess.mapping).toEqual({ time: 0, picker: 1, order: 2, loc: null, locParts: [3, 4, 5], sku: 6, qty: 7, date: null, tour: null });
    expect(f.timeFormat).toBe("month/day/year");
    expect(f.shape).toEqual({ picks: 782, trips: 160, pickers: 3, aisles: 10, bays: 24, blocks: 1 });
  });

  it("already-good.csv: every trip within 2% of the best order", () => {
    const f = chain("already-good.csv");
    expect(f.shape).toEqual({ picks: 562, trips: 75, pickers: 3, aisles: 12, bays: 20, blocks: 1 });
    // No floor number needs changing for this one.
    expect(synthFloor(SHAPES["already-good.csv"].synth)).toEqual(DEFAULT_FLOOR);
    const r = audit({ layout: f.floor.layout, stops: f.floor.stops, picks: f.picks, tours: f.tours, params: DEFAULT_PARAMS });
    for (const t of r.tours) expect(t.walked).toBeLessThanOrEqual(t.best * 1.02 + 1e-9);
    expect(r.metres.walked / r.metres.best).toBeLessThan(1.01);
  });

  it("the two that are not logs", () => {
    const code = (name: string) => {
      try {
        readTable(bytes(name), name);
      } catch (e) {
        return e instanceof ReadError ? e.code : e;
      }
    };
    expect(code("not-a-log.pdf")).toBe("pdf");
    expect(code("empty.csv")).toBe("empty");
  });
});
