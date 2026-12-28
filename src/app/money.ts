import type { AuditResult } from "../engine/types";
import type { Lang } from "./format";
import type { Dict } from "./i18n";
import type { Doubt } from "./seam";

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

/** About an hour's cost in each currency, to start from and to tell a slip of the finger from a wage. */
export const USUAL: Record<string, number> = { EUR: 18, USD: 20, GBP: 15, UZS: 25_000, RUB: 400, KZT: 2000, CNY: 30, PLN: 35, TRY: 250, AED: 20 };
export const mostRate = (currency: string) => (USUAL[currency] ?? 1000) * 20;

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

/** Under this share, nobody could call it waste. */
const NOTHING = 0.01;
export const isNothing = (m: { walked: number; best: number }) => m.walked - m.best <= m.walked * NOTHING;

/** The last digit that is shown, metres: tenths of a kilometre, and whole ones from a thousand up. */
export const grainOf = (walked: number) => (walked < 2000 ? 1 : walked < 999_950 ? 100 : 1000);

// Sums of the same metres taken in another order differ in the ninth decimal, which must not tip a half.
const steps = (m: number, grain: number) => Math.round(Number((m / grain).toFixed(6)));

/** Walked, wasted and best as they are shown. The first two are rounded and the last is what is left, so they add up. */
export function shown(m: { walked: number; best: number }, grain: number) {
  const walked = steps(m.walked, grain) * grain;
  const wasted = steps(m.walked - m.best, grain) * grain;
  return { walked, wasted, best: walked - wasted };
}

/** Metres the way a sentence says them. Hours and money are made of these, so the same metres never cost two sums. */
export const said = (m: number) => {
  const grain = Math.round(m) < 1000 ? 1 : m < 999_950 ? 100 : 1000;
  return steps(m, grain) * grain;
};

/** Parts rounded to `grain` so that they add up to the total as it is shown: those with the most left over are rounded up. */
export function split(parts: number[], total: number, grain: number): number[] {
  const exact = parts.map((p) => Number((p / grain).toFixed(6)));
  const out = exact.map(Math.floor);
  let left = steps(total, grain) - out.reduce((a, b) => a + b, 0);
  const order = out.map((_, i) => i).sort((a, b) => exact[b] - out[b] - (exact[a] - out[a]) || a - b);
  for (let i = 0; left > 0 && order.length; i = (i + 1) % order.length, left--) out[order[i]]++;
  for (let i = order.length - 1; left < 0 && i >= 0; i--) if (out[order[i]] > 0) out[order[i]]--, left++;
  return out.map((n) => n * grain);
}

/** Over this share of rows left out, the verdict says so itself. */
export const MANY_LOST = 0.02;

/** What sorting the pick list by aisle and bay saves, or null when it would show as nothing. */
export const sortSaves = (m: { walked: number; sorted: number; best: number }) => (!isNothing(m) && steps(m.walked - m.sorted, grainOf(m.walked)) > 0 ? m.walked - m.sorted : null);

/**
 * What each way to walk less adds, metres. Null: no number to give.
 * The sort and the shortest order are both against the walk as it was. Carts
 * and places come on top of the shortest order, so theirs are against that.
 */
export function ways({ metres: m, batching, slotting }: Pick<AuditResult, "metres" | "batching" | "slotting">, cartOrders: number) {
  return {
    sort: sortSaves(m),
    order: isNothing(m) ? null : m.walked - m.best,
    carts: batching.available && cartOrders > 1 ? m.best - m.batched : null,
    slots: slotting.swaps.length ? m.best - m.slotted : null,
    all: m.walked - m.combined,
  };
}

/** One unit for a whole log: under two kilometres of walking, everything is in metres. */
export const unitFor = (walked: number): "m" | "km" => (walked < 2000 ? "m" : "km");

/** Fewer picks than this is a try, not a working day to make a year of. */
export const FEW_PICKS = 50;

/** A handful of picks, or a reading the person was stopped for and counted anyway, makes no year. */
export const moneyText = (t: Dict, c: { picks: number; days: number }, doubts: Pick<Doubt, "level" | "kind">[] = []) =>
  (c.days > 1 ? t.verdict.moneyDays : t.verdict.money).replace("{yearly}", c.picks < FEW_PICKS || doubts.some((d) => d.level === "stop") ? "" : t.verdict.yearly);

export interface Place {
  name: string;
  walked: number;
  wasted: number;
  /** One of the walkways across, not an aisle. */
  across?: boolean;
}

/**
 * The places with the most of it, and one row for all the others. `total` is
 * what the column has to add up to, `grain` the metres of its last digit.
 */
export function worst(places: Place[], by: "walked" | "wasted", most: number, total: { walked: number; wasted: number }, grain: number) {
  const sorted = [...places].sort((a, b) => b[by] - a[by]);
  for (let n = sorted.length <= most + 1 ? sorted.length : most; ; n--) {
    const others = sorted.slice(n);
    const sum = (k: "walked" | "wasted") => others.reduce((a, p) => a + p[k], 0);
    const rows = [...sorted.slice(0, n), ...(others.length ? [{ name: "", walked: sum("walked"), wasted: sum("wasted") }] : [])];
    const [walked, wasted] = (["walked", "wasted"] as const).map((k) => split(rows.map((p) => p[k]), total[k], grain));
    const as = rows.map((p, i) => ({ ...p, walked: walked[i], wasted: wasted[i] }));
    // With a last row for the others, a row that shows zero says nothing.
    if (others.length && n > 1 && as[n - 1][by] === 0) continue;
    return { top: as.slice(0, n), rest: others.length ? { count: others.length, aisles: others.every((p) => !p.across), walked: as[n].walked, wasted: as[n].wasted } : null };
  }
}
