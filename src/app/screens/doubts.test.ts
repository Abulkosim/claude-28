import { expect, it } from "vitest";
import type { Doubt } from "../data";
import { main } from "./trust";

const d = (kind: Doubt["kind"], n = 0, level: Doubt["level"] = "warn"): Doubt => ({ kind, level, n });
const kinds = (all: Doubt[], lostSaid = false) => main(all, lostSaid).map((x) => x.kind);

it("keeps to doubts about the number beside the headline", () => {
  const reading = ["trip-column-ignored", "not-first-sheet", "sheets-joined", "filled-down", "no-header", "rows-filtered", "stray-dates", "negative-quantities", "orders-merged", "mixed-dates"] as const;
  expect(kinds([...reading.map((k) => d(k, 5)), d("high-waste", 60)])).toEqual(["high-waste"]);
});
it("always says what the person was warned of and counted anyway, and says it first", () => {
  expect(kinds([d("two-readings"), d("no-time", 0, "stop"), d("high-waste"), d("giant-trips", 1, "stop")])).toEqual(["no-time", "giant-trips"]);
  expect(kinds([d("no-time", 0, "stop"), d("long-trips", 0, "stop"), d("scanned-later", 0, "stop"), d("high-waste")])).toHaveLength(3);
});
it("says two at most when nothing was overridden", () => {
  expect(kinds([d("two-readings"), d("several-floors"), d("high-waste")])).toEqual(["two-readings", "several-floors"]);
});
it("does not repeat the rows left out", () => {
  expect(kinds([d("many-left-out", 400)], true)).toHaveLength(0);
});
