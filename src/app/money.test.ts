import { expect, it } from "vitest";
import { formatter } from "./format";
import { assumed, worth } from "./money";

const a = { speed: 1.2, rate: 18, currency: "EUR", days: 250 };

it("turns metres into hours and money a day", () => {
  const w = worth(61_200, 1, a);
  expect(w.seconds / 3600).toBeCloseTo(14.17, 2);
  expect(w.perDay).toBe(255);
  expect(w.perYear).toBe(63_750);
});

it("gives hours and money for the same day when the log covers several", () => {
  const [one, five] = [worth(12_240, 1, a), worth(61_200, 5, a)];
  expect(five).toEqual(one);
});

it("makes the year from the daily sum as shown", () => {
  const w = worth(27_222, 1, a);
  expect(w.perYear).toBe(w.perDay * 250);
  expect(formatter("en").about(w.perYear, "EUR")).toBe("€28,000");
});

it("starts from money of the reader's own country, until they set theirs", () => {
  expect(assumed("ru", {})).toEqual({ speed: 1.2, rate: 400, currency: "RUB", days: 250 });
  expect(assumed("zh", { rate: 20, currency: "EUR" })).toMatchObject({ rate: 20, currency: "EUR" });
});
