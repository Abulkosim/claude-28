import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import type { DoubtKind, Issue } from "../src/engine/types";
import { SAMPLE } from "../src/engine/synth";
import { doubtLine, km, report, skippedLine, type Full } from "./report";

const dir = mkdtempSync(join(tmpdir(), "qadam-"));
afterAll(() => rmSync(dir, { recursive: true }));

const main = fileURLToPath(new URL("./qadam.mjs", import.meta.url));
const run = (...args: string[]) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [main, ...args], { encoding: "utf8" });
  return { status, stdout, stderr };
};
const file = (name: string, text: string) => {
  writeFileSync(join(dir, name), text);
  return join(dir, name);
};
const HEAD = "time,picker,order,location";
const rows = (f: (i: number) => string, n = 120) => Array.from({ length: n }, (_, i) => f(i)).join("\n");
const at = (i: number) => `2026-10-13 06:${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`;
const loc = (i: number) => `${"ABCDEF"[i % 6]}-${1 + ((i * 7) % 20)}-${1 + (i % 3)}`;

describe("qadam audit", () => {
  const sample = file("sample.csv", SAMPLE.csv());
  const full = JSON.parse(run("audit", sample, "--json").stdout) as Full;

  it("prints a verdict for the sample", () => {
    const r = run("audit", sample);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("Sort the pick list by aisle");
    expect(r.stdout).toContain("The shortest order for every trip");
    expect(r.stdout).toContain("proven shortest for every trip");
    expect(r.stdout).not.toContain("Skipped");
    expect(r.stdout).not.toContain("Check first");
  });

  it("stops with code 2 on a reading that would mislead, unless told otherwise", () => {
    const f = file("no-names.csv", `time,location\n${rows((i) => `${at(i)},${loc(i)}`)}`);
    const r = run("audit", f);
    expect([r.status, r.stdout]).toEqual([2, ""]);
    expect(r.stderr).toContain("no picker, order or trip column");
    const anyway = run("audit", "--anyway", f);
    expect(anyway.status).toBe(0);
    expect(anyway.stdout.indexOf("Check first")).toBeLessThan(anyway.stdout.indexOf("This log walked"));
  });

  it("gives no verdict without a time column", () => {
    const f = file("no-time.csv", `picker,order,location\n${rows((i) => `Ann,O${i >> 2},${loc(i)}`)}`);
    const r = run("audit", f, "--anyway");
    expect([r.status, r.stdout]).toEqual([2, ""]);
    expect(r.stderr).toContain("time of the pick");
  });

  it("prints no date for a log that has only a clock", () => {
    const f = file("clock.csv", `${HEAD}\n${rows((i) => `${at(i).slice(11)},Ann,O${i >> 2},${loc(i)}`)}`);
    expect(run("audit", f).stdout).not.toContain("1970");
  });

  it("counts a skipped row once, and only rows that were skipped", () => {
    const text = `${HEAD},qty,qty\n${rows((i) => (i === 7 ? `${at(i)},Ann,O1,` : i === 9 ? `${at(i)},Ann,O2,DOCK,1,1` : `${at(i)},Ann,O${i >> 2},${loc(i)},${i === 20 ? "many" : 1},1`))}`;
    expect(run("audit", file("some.csv", text), "--anyway").stdout).toContain("Skipped 2 of 120 rows: 1 without a location, 1 with a location that doesn't fit.");
  });

  it('says "every trip" only when it is every trip', () => {
    const almost = report({ ...full, result: { ...full.result, exactShare: 0.9996 } }, { speed: 1.2, cost: null });
    expect(almost).toContain("proven shortest for 99.9% of trips");
  });

  it("says when a sort, carts or exact swaps are not to be had", () => {
    const { metres, batching, slotting } = full.result;
    const text = report(
      { ...full, result: { ...full.result, metres: { ...metres, sorted: metres.walked + 5 }, batching: { ...batching, available: false, reason: "no-clock" }, slotting: { ...slotting, exact: false, cut: true } } },
      { speed: 1.2, cost: null },
    );
    expect(text).toMatch(/Sort the pick list by aisle and bay +0 m/);
    expect(text).toContain("a fixed sort would not help here");
    expect(text).toContain("no time of day");
    expect(text).toContain("estimated, there may be more");
  });

  it("each way to save shows what it adds", () => {
    const m = full.result.metres;
    const text = run("audit", sample).stdout;
    for (const [name, saved, note] of [
      ["The shortest order for every trip", m.walked - m.best, "includes the sort"],
      ["Put orders on one cart", m.best - m.batched, "on top of the shortest order"],
      ["Move fast items closer", m.best - m.slotted, "on top of the shortest order"],
      ["All together", m.walked - m.combined, ""],
    ] as const) {
      const line = text.split("\n").find((l) => l.includes(name))!;
      expect(line).toContain(` -${km(saved)}`);
      expect(line).toContain(note);
    }
  });

  it("names the floor settings that are off, with their options", () => {
    const text = run("audit", sample).stdout;
    for (const o of ["--paired", "--odd-even", "--cross-every", "--bay", "--pitch", "--door"]) expect(text).toContain(o);
    expect(run("audit", sample, "--paired").stdout).toContain("two rack names to one walking aisle");
  });

  it("promises a lower bound only when the log says what a trip is", () => {
    const bound = "If the trips and the floor above are right, and each pick was scanned at the shelf, the real walk was at least this long.";
    expect(run("audit", sample).stdout).toContain(bound);
    const f = file("orders.csv", `${HEAD}\n${rows((i) => `${at(i)},P${i % 5},O${Math.floor(i / 20)}-${i % 5},${loc(i)}`)}`);
    const text = run("audit", f, "--anyway").stdout;
    expect(text).not.toContain("at least this long");
    expect(text).toContain("each order is taken to start and end at the door");
  });

  it("cuts trips by the rule it is given, and says how", () => {
    expect(run("audit", sample).stdout).toContain("A trip is each value of the trip column (our guess).");
    const { counts } = (JSON.parse(run("audit", sample, "--trips", "orders", "--json").stdout) as Full).result;
    expect(counts.tours).toBe(820);
    expect(run("audit", sample, "--trips", "orders").stdout).toContain("A trip is each order.");
    expect(run("audit", sample, "--trips", "waves").stderr).toContain("--trips needs one of");
    const f = file("short.csv", `time,picker,location\n${rows((i) => `${at(i)},P${i % 5},${loc(i)}`)}`);
    expect(run("audit", f, "--trips", "orders").stderr).toContain("can't be cut by \"orders\"");
  });
});

it("rows that are cut short make up the difference", () => {
  const issue = (kind: Issue["kind"], count: number): Issue => ({ kind, count, row: 1, example: "" });
  expect(skippedLine(100, 90, [issue("short-row", 9), issue("bad-time", 4), issue("bad-quantity", 50)], [{ kind: "returns", level: "warn", n: 1 }])).toBe("Skipped 10 of 100 rows: 4 with a time that can't be read, 1 returned, 5 cut short.");
  expect(skippedLine(100, 80, [], [{ kind: "rows-filtered", level: "warn", n: 17 }, { kind: "stray-dates", level: "warn", n: 3 }])).toBe("Skipped 20 of 100 rows: 17 that are not picks, 3 dated far from the rest.");
  expect(skippedLine(100, 100, [issue("duplicate-header", 1)], [])).toBeNull();
});

it("every doubt has a sentence", () => {
  const kinds: Record<DoubtKind, true> = {
    "no-time": true, "no-trip-column": true, "giant-trips": true, "one-pick-trips": true, "no-walk-order": true, "nothing-placed": true,
    "deep-floor": true, "sparse-bays": true, "sparse-floor": true, "short-aisles": true, "date-locations": true, "opaque-locations": true,
    "many-left-out": true, "filled-down": true, "mixed-rows": true, "other-sheets": true, "sheets-joined": true, "not-first-sheet": true,
    "orders-merged": true, "trip-column-ignored": true, "mixed-dates": true, returns: true, "high-waste": true,
    "two-readings": true, "no-picker-column": true, "long-trips": true, "too-far-for-the-clock": true, "scanned-later": true, "stray-dates": true,
    "negative-quantities": true, "rows-filtered": true, "several-floors": true, "zone-left-out": true, "no-header": true,
      "trips-merged": true,
      "trips-handed-over": true,
      "blank-trips": true,
      "shared-names": true,
      "unused-cart": true,
      "minute-times": true,
      "even-scans": true,
      "no-dates": true,
      "repeated-rows": true,
      "bad-quantities": true,
      "aisle-steps": true,
      "aisle-sides": true,
  };
  for (const kind of Object.keys(kinds) as DoubtKind[]) {
    const line = doubtLine({ kind, level: "warn", n: 2, m: 9, example: "X1" });
    expect(line).toMatch(/^[A-Z\d].*\.$/);
    expect(line).not.toMatch(/undefined|NaN/);
  }
});

describe("options", () => {
  const f = file("options.csv", SAMPLE.csv());
  for (const [args, says] of [
    [["--bay", "0"], "--bay needs a number above 0"],
    [["--bay", "-2"], "--bay needs a number above 0"],
    [["--bays", "2.7"], "There is no option --bays. Did you mean --bay?"],
    [["--door", "99"], "--door 99: the floor has"],
    [["--door", "2.5"], "--door needs a whole number"],
    [["--door", "back"], "--door needs left, middle, right"],
    [["--cross-every", "7.5"], "--cross-every needs a whole number"],
    [["--speed", "0"], "--speed needs a number above 0"],
    [["--pitch", ""], "--pitch needs a value"],
    [["--cost"], "--cost needs a value"],
    [["--json=yes"], "--json takes no value"],
  ] as const) {
    it(`${args.join(" ")} is an error in one line`, () => {
      const r = run("audit", f, ...args);
      expect([r.status, r.stdout, r.stderr.trim().split("\n").length]).toEqual([1, "", 1]);
      expect(r.stderr).toContain(says);
    });
  }

  it("--name=value is the same as --name value", () => {
    expect(run("audit", f, "--bay=2.7", "--door=middle").stdout).toBe(run("audit", f, "--bay", "2.7", "--door", "middle").stdout);
  });

  it("money is counted from the distance as printed, and rounded as on the page", () => {
    const { result, ...rest } = JSON.parse(run("audit", f, "--json").stdout) as Full;
    const text = report({ ...rest, result: { ...result, metres: { ...result.metres, walked: 92_000, best: 70_249 } } }, { speed: 1.2, cost: 18 });
    // 21.751 km is printed as 21.8, which is 90.83 and not 90.63.
    expect(text).toContain("21.8 km of it was for nothing");
    expect(text).toContain("about 91 at 18 an hour");
    const less = report({ ...rest, result: { ...result, metres: { ...result.metres, walked: 92_000, best: 81_850 } } }, { speed: 1.2, cost: 18 });
    // 10.150 km is printed as 10.2: 42.5 becomes 43, where 42.29 was 42.
    expect(less).toContain("about 43 at 18 an hour");
  });
});
