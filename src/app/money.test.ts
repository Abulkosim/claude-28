import { expect, it } from "vitest";
import { worth } from "./money";

it("turns metres into hours and money a day", () => {
  const a = { speed: 1.2, rate: 18, currency: "EUR", days: 250 };
  const w = worth(61_200, 1, a);
  expect(w.seconds / 3600).toBeCloseTo(14.17, 2);
  expect(w.perDay).toBeCloseTo(255, 0);
  expect(w.perYear).toBeCloseTo(63_750, 0);
  // A five day log is five days of waste, so a day is a fifth of it.
  expect(worth(61_200, 5, a).perDay).toBeCloseTo(51, 0);
});
