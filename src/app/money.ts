import type { Lang } from "./format";

/** The person's own numbers. They turn metres into hours and money. */
export interface Assumptions {
  /** Walking speed, m/s. */
  speed: number;
  /** Cost of an hour. */
  rate: number;
  currency: string;
  /** Working days a year. */
  days: number;
}

/** Where the money starts, so that the first sum is plausible to the reader. */
const PAY: Record<Lang, Pick<Assumptions, "rate" | "currency">> = {
  en: { rate: 18, currency: "EUR" },
  ru: { rate: 400, currency: "RUB" },
  uz: { rate: 25_000, currency: "UZS" },
  zh: { rate: 30, currency: "CNY" },
};

/** What the person set, over what we start from in their language. */
export const assumed = (lang: Lang, own: Partial<Assumptions>): Assumptions => ({ speed: 1.2, days: 250, ...PAY[lang], ...own });

/**
 * What a distance costs under the person's assumptions, all of it for one day.
 * `days` is how many days the log covers. The year is the daily sum as shown
 * times the working days, so the two can be checked against each other.
 */
export function worth(metres: number, days: number, a: Assumptions) {
  const seconds = metres / a.speed / Math.max(1, days);
  const exact = (seconds / 3600) * a.rate;
  const perDay = exact < 1 ? Math.round(exact * 100) / 100 : Math.round(exact);
  return { seconds, perDay, perYear: perDay * a.days };
}

/** Under this share of the walk, there is no story in the waste. */
export const CLOSE = 0.03;

/** Metres over a whole log that nobody could call waste. */
export const NOTHING = 10;

/** Over this share of rows left out, the verdict says so itself. */
export const MANY_LOST = 0.02;

/** What a plain sort of the list by aisle saves, or null when it saves nothing worth the name. */
export const sortSaves = (m: { walked: number; sShape: number }) => (m.walked - m.sShape >= NOTHING ? m.walked - m.sShape : null);
