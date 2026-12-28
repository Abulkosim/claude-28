import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { DEFAULT_PARAMS } from "../../engine/types";
import * as reader from "../reader";
import type { Doubt, Source } from "../seam";
import { main, toCheck } from "./trust";

const d = (kind: Doubt["kind"], n = 0, level: Doubt["level"] = "warn"): Doubt => ({ kind, level, n });
const kinds = (all: Doubt[], lostSaid = false) => main(all, lostSaid).map((x) => x.kind);

it("keeps to doubts about the number beside the headline", () => {
  const reading = ["trip-column-ignored", "not-first-sheet", "sheets-joined", "filled-down", "no-header", "rows-filtered", "stray-dates", "negative-quantities", "orders-merged", "mixed-dates"] as const;
  expect(kinds([...reading.map((k) => d(k, 5)), d("high-waste", 60)])).toEqual(["high-waste"]);
});
it("always says what the person was warned of and counted anyway, and says it first", () => {
  expect(kinds([d("two-readings"), d("no-time", 0, "stop"), d("high-waste"), d("giant-trips", 1, "stop")])).toEqual(["no-time", "giant-trips", "high-waste"]);
  expect(kinds([d("no-time", 0, "stop"), d("long-trips", 0, "stop"), d("scanned-later", 0, "stop"), d("two-readings")])).toHaveLength(3);
});
it("always says that times to the minute make the waste less certain", () => {
  expect(kinds([d("minute-times"), d("two-readings"), d("unused-cart"), d("trips-merged")])).toEqual(["unused-cart", "two-readings", "minute-times"]);
  expect(kinds([d("minute-times"), d("trips-merged")])).toEqual(["trips-merged", "minute-times"]);
});
it("says two others at most when nothing was overridden", () => {
  expect(kinds([d("two-readings"), d("several-floors"), d("deep-floor")])).toEqual(["two-readings", "several-floors"]);
});
it("does not repeat the rows left out", () => {
  expect(kinds([d("many-left-out", 400)], true)).toHaveLength(0);
});

it("shows every doubt of a file, on the check screen or beside the headline", async () => {
  const log = (head: string, line: (i: number) => string) => `${head}\n${Array.from({ length: 240 }, (_, i) => line(i)).join("\n")}`;
  const at = (i: number) => new Date(Date.UTC(2026, 9, 12, 6) + i * 45_000 + Math.floor(i / 12) * 240_000).toISOString().slice(0, 19).replace("T", " ");
  const loc = (i: number) => `${"ABCDEF"[(i * 7) % 6]}-${String(1 + ((i * 11) % 24)).padStart(2, "0")}-1`;
  const made: Record<string, string> = {
    "vagn.csv": log("Fecha y hora,Ubicación,Operario,Vagn,Pedido,Artículo", (i) => `${at(i)},${loc(i)},Karl,C0${1 + (Math.floor(i / 12) % 5)},${9000 + Math.floor(i / 3)},SKU-${(i * 37) % 97}`),
    "far.csv": log("Time,Location,Order", (i) => `${at(i)},${i % 2 ? "A-01-1" : "F-24-1"},${Math.floor(i / 12)}`),
  };
  const sources: Source[] = [
    ...["sklad-smena.csv", "split-columns.csv", "wave-export.xlsx", "transactions.csv", "cart-reused.csv", "carts-no-column.csv", "already-good.csv"].map((n) => ({ id: n, file: new File([readFileSync(`tests/fixtures/${n}`)], n) })),
    ...Object.entries(made).map(([n, body]) => ({ id: n, file: new File([body], n) })),
  ];
  const seen = new Set<string>();
  for (const s of sources) {
    const { settings } = await reader.open(s, () => {});
    const p = await reader.preview(s, settings);
    const c = await reader.count(s, settings, DEFAULT_PARAMS, () => {});
    // What the command line prints, from the same two calls.
    const printed = c.doubts.map((x) => x.kind);
    const shown = [...toCheck(p.doubts, false, p.picks), ...main(c.doubts, false)].map((x) => x.kind);
    expect(printed.filter((k) => !shown.includes(k)), s.id).toEqual([]);
    printed.forEach((k) => seen.add(`${s.id} ${k}`));
  }
  expect([...seen]).toContain("vagn.csv unused-cart");
  expect([...seen]).toContain("far.csv high-waste");
});
