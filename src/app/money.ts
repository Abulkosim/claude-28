import type { Assumptions } from "./store";

/** What a distance costs under the person's assumptions. `days` is how many days the log covers. */
export function worth(metres: number, days: number, a: Assumptions) {
  const seconds = metres / a.speed;
  const perDay = ((seconds / 3600) * a.rate) / Math.max(1, days);
  return { seconds, perDay, perYear: perDay * a.days };
}

/** Under this share of the walk, there is no story in the waste. */
export const CLOSE = 0.03;

/** Metres over a whole log that nobody could call waste. */
export const NOTHING = 10;
