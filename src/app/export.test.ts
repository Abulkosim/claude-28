import { expect, it } from "vitest";
import { DEFAULT_PARAMS } from "../engine/types";
import { buildShift } from "../floor";
import { bestOrders, itemsMoved, sheet, swapList } from "./export";
import { en } from "./i18n/en";
import * as reader from "./reader";
import { tripTotals } from "./trip";

const counted = async () => {
  const s = { id: "sample", file: null };
  const o = await reader.open(s, () => {});
  const tally = await reader.count(s, o.settings, DEFAULT_PARAMS, () => {});
  return { ...tally, shift: buildShift(tally.input, tally.result) };
};

it("writes a table that Excel opens in columns, whatever is in it", () => {
  const rows = [["Location", "m"], ['A "1", B', 7], ["=1+1", -3], [" Склад;1", 0]];
  expect(sheet(rows, "en")).toBe('\ufeffLocation,m\r\n"A ""1"", B",7\r\n\'=1+1,-3\r\n Склад;1,0\r\n');
  // Where the decimal mark is a comma, Excel cuts at semicolons.
  expect(sheet(rows, "ru").split("\r\n")[0]).toBe("\ufeffLocation;m");
  expect(sheet(rows, "ru")).toContain('" Склад;1";0');
});

it("follows the items through the swaps before", () => {
  const swaps = [{ a: "far", b: "near" }, { a: "other", b: "near" }];
  const picks = [{ loc: "far", sku: "fast" }, { loc: "far", sku: "fast" }, { loc: "far", sku: "slow" }, { loc: "near", sku: "dusty" }, { loc: "other", sku: "" }];
  expect(itemsMoved(swaps, picks)).toEqual([{ a: "fast / slow", b: "dusty" }, { a: "", b: "fast / slow" }]);
});

it("lists the swaps with a running total that ends at what they save together", async () => {
  const c = await counted();
  const rows = swapList(c, en);
  const { metres, slotting } = c.result;
  expect(rows).toHaveLength(slotting.swaps.length + 1);
  expect(rows.every((r) => r.length === rows[0].length)).toBe(true);
  expect(rows.at(-1)!.at(-1)).toBe(Math.round(metres.best - metres.slotted));
  expect(rows.slice(1).reduce((n, r) => n + Number(r.at(-2)), 0)).toBe(rows.at(-1)!.at(-1));
  expect(rows[1].slice(0, 2)).toEqual([1, slotting.swaps[0].a]);
});

it("lists every trip in its best order, door to door", async () => {
  const c = await counted();
  const rows = bestOrders(c, en).slice(1);
  expect(rows).toHaveLength(c.input.picks.length + c.input.tours.length);
  const k = c.input.tours.findIndex((x) => x.id === "T-00106");
  const own = rows.filter((r) => r[0] === "T-00106");
  expect(own.reduce((n, r) => n + Number(r.at(-1)), 0)).toBe(tripTotals(c.result)[k].best);
  const first = c.input.picks[c.input.tours[k].picks[c.result.tours[k].bestOrder[0]]];
  expect(own[0].slice(0, 6)).toEqual(["T-00106", first.picker, 1, first.loc, first.sku, first.order]);
  expect(own.at(-1)!.slice(2, 4)).toEqual(["", en.trips.toDoor]);
});
