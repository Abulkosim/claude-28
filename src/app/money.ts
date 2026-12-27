import type { AuditResult } from "../engine/types";
import type { Lang } from "./format";
import type { Dict } from "./i18n";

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
  // Three figures: it stands after "about".
  const perDay = exact < 1 ? Math.round(exact * 100) / 100 : Math.round(Number(exact.toPrecision(3)));
  return { seconds, perDay, perYear: perDay * a.days };
}

/** Under this share of the walk, there is no story in the waste. */
export const CLOSE = 0.03;

/** Metres over a whole log that nobody could call waste. */
export const NOTHING = 10;

/** Over this share of rows left out, the verdict says so itself. */
export const MANY_LOST = 0.02;

/** What sorting the pick list by aisle and bay saves, or null when it saves nothing worth the name. */
export const sortSaves = (m: { walked: number; sorted: number }) => (m.walked - m.sorted >= NOTHING ? m.walked - m.sorted : null);

/**
 * What each way to walk less adds, metres. Null: no number to give.
 * The sort and the shortest order are both against the walk as it was. Carts
 * and places come on top of the shortest order, so theirs are against that.
 */
export function ways({ metres: m, batching, slotting }: Pick<AuditResult, "metres" | "batching" | "slotting">, cartOrders: number) {
  return {
    sort: sortSaves(m),
    order: m.walked - m.best < NOTHING ? null : m.walked - m.best,
    carts: batching.available && cartOrders > 1 ? m.best - m.batched : null,
    slots: slotting.swaps.length ? m.best - m.slotted : null,
    all: m.walked - m.combined,
  };
}

/** One unit for a whole log: under two kilometres of walking, everything is in metres. */
export const unitFor = (walked: number): "m" | "km" => (walked < 2000 ? "m" : "km");

/** Fewer picks than this is a try, not a working day to make a year of. */
export const FEW_PICKS = 50;

export const moneyText = (t: Dict, c: { picks: number; days: number }) => (c.days > 1 ? t.verdict.moneyDays : t.verdict.money).replace("{yearly}", c.picks < FEW_PICKS ? "" : t.verdict.yearly);

export interface Place {
  name: string;
  walked: number;
  wasted: number;
  /** One of the walkways across, not an aisle. */
  across?: boolean;
}

/**
 * The places with the most of it, and one row for all the others. `grain` is
 * the metres the last shown digit stands for: the last row takes up the
 * rounding, so the column adds up to the total beside the floor.
 */
export function worst(places: Place[], by: "walked" | "wasted", most: number, grain: number) {
  const sorted = [...places].sort((a, b) => b[by] - a[by]);
  if (sorted.length <= most + 1) return { top: sorted, rest: null };
  // A row that shows zero says nothing.
  const top = sorted.slice(0, most).filter((p, i) => i === 0 || Math.round(p[by] / grain) > 0);
  const others = sorted.slice(top.length);
  const left = (k: "walked" | "wasted") => {
    const shown = (v: number) => Math.round(v / grain);
    return Math.max(0, shown(sorted.reduce((n, p) => n + p[k], 0)) - top.reduce((n, p) => n + shown(p[k]), 0)) * grain;
  };
  return { top, rest: { count: others.length, aisles: others.every((p) => !p.across), walked: left("walked"), wasted: left("wasted") } };
}
