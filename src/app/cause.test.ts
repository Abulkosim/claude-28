import { describe, expect, it } from "vitest";
import type { Issue } from "../engine/types";
import { fitOfRows, leftOut, whyNone } from "./cause";
import { DEFAULT_PARAMS } from "../engine/types";
import * as reader from "./reader";

const issue = (kind: Issue["kind"], count: number): Issue => ({ kind, count, row: 2, example: "" });
const returns = (n: number) => [{ kind: "returns" as const, level: "warn" as const, n, m: n, example: "row 2: -3" }];

describe("why no row can be counted", () => {
  it("names the biggest cause and the control that fixes it", () => {
    expect(whyNone({ issues: [], doubts: returns(620), unknown: 0 })).toEqual({ cause: "returns", at: "col-qty" });
    expect(whyNone({ issues: [issue("bad-time", 30)], doubts: returns(620), unknown: 0 }).cause).toBe("returns");
    expect(whyNone({ issues: [issue("bad-time", 400)], doubts: returns(20), unknown: 0 })).toEqual({ cause: "bad-time", at: "col-time" });
    expect(whyNone({ issues: [issue("empty-location", 9)], doubts: [], unknown: 0 })).toEqual({ cause: "empty-location", at: "col-loc" });
    expect(whyNone({ issues: [issue("bad-location", 9)], doubts: [], unknown: 4 })).toEqual({ cause: "bad-location", at: "codes" });
  });
  it("points at the location, not at the time, when nothing is known", () => {
    expect(whyNone({ issues: [], doubts: [], unknown: 0 })).toEqual({ cause: "other", at: "col-loc" });
    expect(whyNone({ issues: [], doubts: [{ kind: "rows-filtered", level: "warn", n: 50 }], unknown: 0 })).toEqual({ cause: "filtered", at: "rows" });
  });
});

describe("what was left out", () => {
  it("counts returns, and rows no one has named", () => {
    expect(leftOut({ issues: [issue("bad-time", 10), issue("bad-quantity", 5)], doubts: returns(620), lost: 640 })).toEqual({ returns: 620, stray: 0, filtered: 0, copies: 0, other: 10 });
    expect(leftOut({ issues: [], doubts: [{ kind: "repeated-rows", level: "warn", n: 30 }], lost: 30 })).toEqual({ returns: 0, stray: 0, filtered: 0, copies: 30, other: 0 });
  });
  it("is never nothing when rows are missing from the picks", async () => {
    // Every third row is a return, and a type column marks some that are not picks.
    const body = Array.from({ length: 90 }, (_, i) => `2026-10-13 08:${String(i % 60).padStart(2, "0")},Ann,O${i >> 2},${"ABCD"[i % 4]}-${1 + (i % 9)}-1,${i % 3 ? 2 : -2}`).join("\n");
    const s = { id: "neg", file: new File([`time,picker,order,location,qty\n${body}`], "neg.csv") };
    const o = await reader.open(s, () => {});
    const p = await reader.preview(s, o.settings);
    expect(leftOut({ ...p, lost: o.rows - p.picks })).toMatchObject({ returns: 30, other: 0 });
    const fixed = { ...o.settings, mapping: { ...o.settings.mapping, qty: null } };
    expect((await reader.count(s, fixed, DEFAULT_PARAMS, () => {})).lost).toBe(0);
  });
});

it("says how many rows fit, not how many different codes", () => {
  const p = { picks: 100, issues: [issue("bad-location", 300)], floor: { stops: { a: 0, b: 0, c: 0 }, unknown: [{ code: "DOCK", count: 300 }] } };
  expect(fitOfRows(p)).toEqual({ share: 0.25, codes: 3, all: 4 });
  expect(fitOfRows({ picks: 0, issues: [], floor: { stops: {}, unknown: [] } })).toBeNull();
});
