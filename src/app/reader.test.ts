import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_PARAMS } from "../engine/types";
import * as reader from "./reader";
import type { Opened, Settings, Source } from "./seam";

const fixture = (name: string): Source => ({ id: name, file: new File([readFileSync(`tests/fixtures/${name}`)], name) });
const text = (name: string, body: string): Source => ({ id: name, file: new File([body], name) });
const quiet = () => {};
const open = (s: Source) => reader.open(s, quiet);
const count = (s: Source, o: Opened, patch: Partial<Settings["floor"]> = {}) => reader.count(s, { ...o.settings, floor: { ...o.settings.floor, ...patch } }, DEFAULT_PARAMS, quiet);
const code = (p: Promise<unknown>) => p.then(() => "read", (e) => e.code);

describe("the files a person drops", () => {
  it("opens the sample and counts it", async () => {
    const s: Source = { id: "sample", file: null };
    const o = await open(s);
    const { result: r } = await count(s, o);
    expect(o).toMatchObject({ sample: true, rows: 4168 });
    expect([r.metres.walked, r.metres.best].map(Math.round)).toEqual([207278, 180056]);
  });
  it("joins a location that is split over three columns", async () => {
    const s = fixture("split-columns.csv");
    const o = await open(s);
    expect(o.settings.mapping.loc).toBeNull();
    expect(o.settings.mapping.locParts).toHaveLength(3);
    const p = await reader.preview(s, o.settings);
    expect(p.pattern.fit).toBe(1);
    expect(p.floor.layout.aisles).toBe(10);
    expect(p.dates).toMatchObject({ order: ["month", "day", "year"], unsure: false });
  });
  it("changes the walk when two racks share an aisle", async () => {
    const s = fixture("wave-export.xlsx");
    const o = await open(s);
    const [apart, paired] = [await count(s, o), await count(s, o, { pairedRacks: true })];
    expect(paired.input.layout.aisles * 2).toBe(apart.input.layout.aisles);
    expect(1 - paired.result.metres.best / paired.result.metres.walked).toBeCloseTo(0.396, 3);
  });
  it("says why a file can't be read", async () => {
    expect(await code(open(fixture("not-a-log.pdf")))).toBe("pdf");
    expect(await code(open(fixture("empty.csv")))).toBe("empty");
    expect(await code(open(text("web.xls", "<html><table><tr><td>1</td></tr></table></html>")))).toBe("html");
    expect(await code(open(text("bare.csv", "time,location\n")))).toBe("no-rows");
  });
});

describe("dates that read both ways", () => {
  const rows = (sep: string) => Array.from({ length: 30 }, (_, i) => `0${1 + (i % 3)}${sep}04${sep}2026 08:${String(i).padStart(2, "0")},Ann,O${i >> 2},A-${1 + (i % 9)}-1`).join("\n");
  const log = text("both.csv", `time,picker,order,location\n${rows("/")}\n`);
  it("asks, and turns them round", async () => {
    const o = await open(log);
    const first = await reader.preview(log, o.settings);
    expect(first.dates).toMatchObject({ unsure: true, order: ["day", "month", "year"], sep: "/", example: "01/04/2026" });
    expect(new Date(first.span![0]).toISOString()).toBe("2026-04-01T08:00:00.000Z");
    const turned = await reader.preview(log, { ...o.settings, monthFirst: true });
    expect(turned.dates).toMatchObject({ unsure: true, order: ["month", "day", "year"] });
    expect(new Date(turned.span![0]).toISOString()).toBe("2026-01-04T08:00:00.000Z");
    expect(turned.picks).toBe(first.picks);
  });
  it("says when a log has only a clock", async () => {
    const s = text("clock.csv", "time,picker,order,location\n" + Array.from({ length: 20 }, (_, i) => `08:${10 + i},Ann,O${i >> 2},A-${1 + (i % 9)}-1`).join("\n"));
    const o = await open(s);
    expect((await reader.preview(s, o.settings)).dates.order).toBe("none");
  });
});

describe("cutting codes another way", () => {
  const codes = Array.from({ length: 400 }, (_, i) => `${"ABCDEFGH"[i % 8]}${String(1 + (i % 25)).padStart(2, "0")}${String(1 + (i % 4)).padStart(2, "0")}`);
  it("cuts by length, with examples and a guess at the parts", () => {
    const p = reader.cutAs([...codes, "DOCK"], { mode: "fixed", widths: [1, 2, 2] });
    expect(p.roles).toEqual(["aisle", "bay", "level"]);
    expect(p.examples[0].tokens).toHaveLength(3);
    expect(p.fit).toBeGreaterThan(0.98);
    expect(p.fit).toBeLessThan(1);
  });
  it("cuts letters from digits", () => {
    const p = reader.cutAs(["A12-3", "B07-1", "C22-2", "D01-4"], { mode: "class" });
    expect(p.examples[0].tokens).toEqual(["A", "12", "3"]);
  });
});
