import { describe, expect, it } from "vitest";
import type { LocationPattern, TokenRole } from "../types";
import { guessLocationPattern, splitLocation } from "./index";

const L = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const pad = (n: number, w: number) => String(n).padStart(w, "0");
/** Every place on a floor, through a format. */
const all = (f: (a: number, b: number, l: number) => string, aisles = 12, bays = 30, levels = 4) => {
  const out: string[] = [];
  for (let a = 1; a <= aisles; a++) for (let b = 1; b <= bays; b++) for (let l = 1; l <= levels; l++) out.push(f(a, b, l));
  return out;
};
const role = (p: LocationPattern, code: string, r: TokenRole) => splitLocation(code, p)?.filter((_, i) => p.roles[i] === r).join("+");
const reads = (p: LocationPattern, code: string) => [role(p, code, "aisle"), role(p, code, "bay"), role(p, code, "level")];

describe("guessLocationPattern", () => {
  // name, codes from a whole floor, a handful of codes, a code and how it reads
  const cases: [string, string[], string[], string, (string | undefined)[]][] = [
    ["A-12-3", all((a, b, l) => `${L[a - 1]}-${b}-${l}`), ["A-12-3", "B-7-1", "C-20-2"], "A-12-3", ["A", "12", "3"]],
    ["A12-3", all((a, b, l) => `${L[a - 1]}${b}-${l}`), ["A12-3", "B07-1", "C20-2"], "A12-3", ["A", "12", "3"]],
    ["A1203", all((a, b, l) => `${L[a - 1]}${pad(b, 2)}${pad(l, 2)}`), ["A1203", "B0701", "C2002"], "A1203", ["A", "12", "03"]],
    ["12.045.03", all((a, b, l) => `${pad(a, 2)}.${pad(b, 3)}.${pad(l, 2)}`, 14, 60), ["12.045.03", "03.012.01", "07.101.02"], "12.045.03", ["12", "045", "03"]],
    ["AA 014 C", all((a, b, l) => `A${L[a - 1]} ${pad(b, 3)} ${L[l - 1]}`), ["AA 014 C", "AB 002 A", "AC 031 B"], "AA 014 C", ["AA", "014", "C"]],
    ["R07B12L3", all((a, b, l) => `R${pad(a, 2)}B${pad(b, 2)}L${l}`), ["R07B12L3", "R01B02L1", "R02B22L2"], "R07B12L3", ["07", "12", "3"]],
    ["lower case and spaces", all((a, b, l) => ` ${L[a - 1].toLowerCase()} - ${b} - ${l} `), ["a-12 -3", " b-7-1", "c-20-2 "], "a - 12 - 3", ["a", "12", "3"]],
    ["120503, digits only", all((a, b, l) => `${pad(a, 2)}${pad(b, 2)}${pad(l, 2)}`), ["120503", "010701", "032002"], "120503", ["12", "05", "03"]],
    ["A-12, no level", all((a, b) => `${L[a - 1]}-${b}`, 12, 30, 1), ["A-12", "B-7", "C-20"], "A-12", ["A", "12", ""]],
    ["A1-12-3, aisles with a digit", all((a, b, l) => `${L[a % 3]}${a % 4}-${b}-${l}`), ["A1-12-3", "B2-7-1", "A2-20-2"], "A1-12-3", ["A1", "12", "3"]],
  ];
  for (const [name, many, few, code, want] of cases) {
    it(name, () => {
      for (const codes of [many, few]) {
        const p = guessLocationPattern(codes);
        expect(reads(p, code)).toEqual(want);
        expect(p.fit).toBe(1);
        expect(p.roles.filter((r) => r === "bay")).toHaveLength(1);
        expect(p.examples.length).toBeGreaterThan(0);
        for (const e of p.examples) expect(splitLocation(e.code, p)).toEqual(e.tokens);
      }
    });
  }

  it("03-017-2-B is aisle, bay, level, slot", () => {
    const many = all((a, b, l) => `${pad(a, 2)}-${pad(b, 3)}-${l}`).flatMap((c) => ["A", "B"].map((s) => `${c}-${s}`));
    for (const codes of [many, ["03-017-2-B", "01-002-1-A", "02-031-3-C"]]) expect(guessLocationPattern(codes).roles).toEqual(["aisle", "bay", "level", "slot"]);
  });

  it("Z1-A-12-3 is zone, aisle, bay, level", () => {
    const many = ["Z1", "Z2", "Z3"].flatMap((z) => all((a, b, l) => `${z}-${L[a - 1]}-${b}-${l}`));
    for (const codes of [many, ["Z1-A-12-3", "Z1-B-03-1", "Z2-C-07-4"]]) expect(guessLocationPattern(codes).roles).toEqual(["zone", "aisle", "bay", "level"]);
    expect(guessLocationPattern(all((a, b, l) => `Z1-${L[a - 1]}-${b}-${l}`)).roles).toEqual(["ignore", "aisle", "bay", "level"]);
  });

  it("numeric zones with more aisles than bays", () => {
    const codes = ["1", "2"].flatMap((z) => all((a, b, l) => `${z}-${pad(a, 2)}-${pad(b, 2)}-${l}`, 24, 14));
    expect(guessLocationPattern(codes).roles).toEqual(["zone", "aisle", "bay", "level"]);
  });

  it("a constant warehouse name is ignored, also with one odd code", () => {
    const codes = all((a, b, l) => `WH1-${L[a - 1]}${pad(b, 2)}-${l}`);
    const p = guessLocationPattern([...codes, "WH9-A01-1"]);
    expect(reads(p, "WH1-C07-2")).toEqual(["C", "07", "2"]);
  });

  it("long bay numbers stay whole, bay and level run together come apart", () => {
    const bays = guessLocationPattern(all((a, b) => `${L[a - 1]}${pad(b, 3)}`, 8, 120, 1));
    expect(reads(bays, "B117")).toEqual(["B", "117", ""]);
    const both = guessLocationPattern(all((a, b, l) => `${L[a - 1]}${pad(b, 2)}${l}`));
    expect(reads(both, "B123")).toEqual(["B", "12", "3"]);
    // Regression: with five or six levels, "bay and level" looked like one long run of bays.
    const six = guessLocationPattern(all((a, b, l) => `${L[a - 1]}${pad(b, 2)}${l}`, 5, 60, 6));
    expect(reads(six, "B123")).toEqual(["B", "12", "3"]);
    const digits = guessLocationPattern(all((a, b, l) => `${pad(a, 2)}${pad(b, 2)}${l}`, 5, 60, 6));
    expect(reads(digits, "02255")).toEqual(["02", "25", "5"]);
  });

  it("one aisle only", () => {
    const p = guessLocationPattern(["A-1", "A-2", "A-9"]);
    expect(p.roles).toEqual(["aisle", "bay"]);
  });

  it("codes that don't fit lower the fit and split to null", () => {
    const p = guessLocationPattern([...all((a, b, l) => `${L[a - 1]}-${b}-${l}`, 5, 9, 2), "DOCK", "RECEIVING 1", "A-x9-1", "", " ", ...Array(7).fill("DOCK")]);
    expect(p.fit).toBeCloseTo(90 / 93);
    for (const c of ["DOCK", "RECEIVING 1", "A-x9-1", "", "A-B-1"]) expect(splitLocation(c, p)).toBeNull();
    const f = guessLocationPattern([...all((a, b, l) => `${L[a - 1]}${pad(b, 2)}${pad(l, 2)}`), "DOCK1"]);
    expect(splitLocation("DOCK1", f)).toBeNull();
  });

  it("never fails on odd input", () => {
    for (const codes of [[], [""], ["A"], ["7"], ["12", "13"], ["-"], ["A-1-1"], ["x", "y-2", "3/4/5/6/7"]]) {
      const p = guessLocationPattern(codes);
      expect(p.fit).toBeGreaterThanOrEqual(0);
      expect(p.fit).toBeLessThanOrEqual(1);
    }
    expect(guessLocationPattern(["A-1-1"]).roles).toEqual(["ignore", "aisle", "bay"]);
  });
});
