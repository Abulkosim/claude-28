/** Numbers, dates and money in the active language. Times are wall-clock times read as UTC, so everything here formats in UTC. */

export type Lang = "en" | "ru" | "uz" | "zh";

/**
 * Chrome ships no Uzbek locale data and quietly falls back to "M10 14, Tue" and
 * "142.1". Uzbek writes numbers the way Russian does, so it borrows those; the
 * dates and the percent sign are written out below.
 */
const INTL: Record<Lang, string> = { en: "en-GB", ru: "ru-RU", uz: "ru-RU", zh: "zh-CN" };

const UZ_DAYS = ["Yak", "Dush", "Sesh", "Chor", "Pay", "Jum", "Shan"];
const UZ_MONTHS = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];

const UNITS: Record<Lang, { km: string; m: string; h: string; min: string; s: string; speed: string }> = {
  en: { km: "km", m: "m", h: "h", min: "min", s: "s", speed: "m/s" },
  ru: { km: "км", m: "м", h: "ч", min: "мин", s: "с", speed: "м/с" },
  uz: { km: "km", m: "m", h: "soat", min: "daqiqa", s: "soniya", speed: "m/s" },
  zh: { km: "公里", m: "米", h: "小时", min: "分钟", s: "秒", speed: "米/秒" },
};

/** Between a number and its unit: never breaks across lines. */
export const NB = "\u00a0";

/** A number with its unit apart, so the unit can be set smaller. */
export interface Quantity {
  value: string;
  unit: string;
  text: string;
}

export interface Format {
  lang: Lang;
  locale: string;
  units: (typeof UNITS)[Lang];
  /** 48,112 */
  int(v: number): string;
  /** Up to two decimals, only as many as needed: 1.2, 18, 0.75 */
  plain(v: number): string;
  /** "187.4 km" from 1,000 m up, "640 m" below, "1,205 km" from a thousand km up. Pass a unit to keep a column in one unit, and `whole` for one without decimals. */
  metres(m: number, unit?: "km" | "m", whole?: boolean): Quantity;
  /** "14 h 10 min", "25 min", "40 s" */
  duration(seconds: number): string;
  money(v: number, currency: string): string;
  /** A sum worked out from assumptions. No cents from one upwards: it is not that exact. */
  sum(v: number, currency: string): string;
  /** A yearly sum to two significant figures: it goes with "about". */
  about(v: number, currency: string): string;
  /** Share 0..1. One decimal below 10%. 99.7% is never rounded up to "all". */
  percent(share: number): string;
  /** The same with a fixed number of decimals, for a column. */
  share(share: number, decimals: 0 | 1): string;
  /** "Walked, km" at the head of a column. */
  inUnit(label: string, unit: string): string;
  /** A name and what it is, and things in a row, the way the language writes them. */
  pair(name: string, value: string): string;
  list(items: string[]): string;
  /** Tue 14 Oct, or Tue 14 Oct 2025 */
  date(t: number, year?: boolean): string;
  /** 14 October 2025 */
  dateLong(t: number): string;
  /** 09:41 */
  time(t: number): string;
  /** Tue 14 Oct, 09:41 */
  dateTime(t: number): string;
  /** Between two sentences. Chinese has none. */
  gap: string;
  /** The full stop after something that was put together from parts. */
  stop: string;
  /** One day, or the first and the last. With the year when they are in different ones, or when asked. */
  span(t0: number, t1: number, year?: boolean): string;
}

const cache = new Map<Lang, Format>();

export function formatter(lang: Lang): Format {
  const hit = cache.get(lang);
  if (hit) return hit;
  const locale = INTL[lang];
  const units = UNITS[lang];
  const nf = (o: Intl.NumberFormatOptions) => new Intl.NumberFormat(locale, o);
  const df = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...o });
  const int = nf({ maximumFractionDigits: 0 });
  const plain = nf({ maximumFractionDigits: 2 });
  const one = nf({ minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const pct0 = nf({ style: "percent", maximumFractionDigits: 0 });
  const pct1 = nf({ style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const day = df({ weekday: "short", day: "numeric", month: "short" });
  const dayYear = df({ weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const long = df({ day: "numeric", month: "long", year: "numeric" });
  const clock = df({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const money = new Map<string, Intl.NumberFormat>();

  const uz = lang === "uz";
  const date = (t: number, year = false) => {
    const how = year ? dayYear : day;
    if (!uz) return lang === "en" ? how.format(t).replace(",", "") : how.format(t).replace(/\s?г\.$/, "");
    const d = new Date(t);
    return `${UZ_DAYS[d.getUTCDay()]}, ${d.getUTCDate()}-${UZ_MONTHS[d.getUTCMonth()].slice(0, 3)}${year ? ` ${d.getUTCFullYear()}` : ""}`;
  };
  const dateLong = (t: number) => {
    // "14 октября 2025 г." would end a sentence with two full stops.
    if (!uz) return long.format(t).replace(/\s?г\.$/, "");
    const d = new Date(t);
    return `${d.getUTCFullYear()}-yil ${d.getUTCDate()}-${UZ_MONTHS[d.getUTCMonth()]}`;
  };
  const percent = (n: Intl.NumberFormat, v: number) => (uz ? n.format(v).replace(/\s/g, "") : n.format(v));

  const f: Format = {
    lang,
    locale,
    units,
    int: (v) => int.format(zero(Math.round(v))),
    plain: (v) => plain.format(zero(v)),
    metres(m, unit, whole) {
      const u = unit ?? (Math.round(Math.abs(m)) >= 1000 ? "km" : "m");
      const value = u === "km" ? (whole || Math.abs(m) >= 999_950 ? int.format(zero(Math.round(m / 1000))) : one.format(zero(Math.round(Number((m / 100).toFixed(6))) / 10))) : int.format(zero(Math.round(m)));
      return { value, unit: units[u], text: value + NB + units[u] };
    },
    duration(seconds) {
      const s = Math.max(0, seconds);
      if (s < 59.5) return `${int.format(s)}${NB}${units.s}`;
      const total = Math.round(s / 60);
      const h = Math.floor(total / 60);
      const min = total % 60;
      const parts: string[] = [];
      if (h) parts.push(`${int.format(h)}${NB}${units.h}`);
      // Past 100 hours the minutes are noise.
      if ((min && h < 100) || !h) parts.push(`${min}${NB}${units.min}`);
      return parts.join(" ");
    },
    money(v, currency) {
      const whole = Math.abs(v) >= 100 || Math.abs(v - Math.round(v)) < 0.005;
      const key = currency + whole;
      let n = money.get(key);
      if (!n) {
        const digits = whole ? 0 : 2;
        n = nf({ style: "currency", currency, currencyDisplay: "narrowSymbol", minimumFractionDigits: digits, maximumFractionDigits: digits });
        money.set(key, n);
      }
      return uz && currency === "UZS" ? `${n.format(zero(v)).replace(/[^\d,\s-]/g, "").trim()}${NB}soʻm` : n.format(zero(v));
    },
    sum: (v, currency) => f.money(Math.abs(v) < 1 ? Math.round(v * 100) / 100 : Math.round(v), currency),
    about: (v, currency) => f.sum(v > 0 ? Number(v.toPrecision(2)) : 0, currency),
    percent(share) {
      if (share > 0.99 && share < 1) return percent(pct1, Math.floor(share * 1000) / 1000);
      return percent(share > 0 && share < 0.0995 ? pct1 : pct0, share);
    },
    share: (v, decimals) => percent(decimals ? pct1 : pct0, v),
    inUnit: (label, unit) => (lang === "zh" ? `${label}（${unit}）` : `${label}, ${unit}`),
    pair: (name, value) => (lang === "zh" ? `${name}：${value}` : `${name}: ${value}`),
    list: (items) => items.join(lang === "zh" ? "，" : ", "),
    date,
    dateLong,
    dateTime: (t) => `${date(t)}${lang === "zh" ? " " : ", "}${clock.format(t)}`,
    gap: lang === "zh" ? "" : " ",
    stop: lang === "zh" ? "。" : ".",
    time: (t) => clock.format(t),
    span(t0, t1, asked) {
      const year = asked || new Date(t0).getUTCFullYear() !== new Date(t1).getUTCFullYear();
      return sameDay(t0, t1) ? date(t0, year) : `${date(t0, year)} – ${date(t1, year)}`;
    },
  };
  cache.set(lang, f);
  return f;
}

const zero = (v: number) => (Object.is(v, -0) ? 0 : v);

const DAY = 86_400_000;
export const sameDay = (a: number, b: number) => Math.floor(a / DAY) === Math.floor(b / DAY);

/** A moment of the replay as the log knows it. The replay starts at the door, before the first pick: near midnight that is the day before. */
export const withinLog = (t: number, first: number, last: number) => Math.min(last, Math.max(first, t));

/** A number a person typed, put between the limits, and which limit it hit. */
export function limited(v: number, min: number, max: number): { value: number; hit: "most" | "least" | null } {
  const exact = Math.round(v * 1e6) / 1e6;
  return { value: Math.min(max, Math.max(min, exact)), hit: exact > max ? "most" : exact < min ? "least" : null };
}

/** What a person typed. Takes "1.2", "1,2", "12 000", "1,204.7", "1.204,7". null when it isn't a number. */
export function parseNumber(text: string): number | null {
  let s = text.trim().replace(/[\s\u00a0\u202f'\u2019]/g, "");
  if (!/^[-−+]?[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  s = s.replace("−", "-");
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    // Both: the later one is the decimal mark.
    s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma >= 0) {
    // "12,000" is twelve thousand, "0,125" and "1,2" are decimals.
    s = /^[-+]?[1-9]\d{0,2}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  } else if ((s.match(/\./g) ?? []).length > 1) {
    s = s.replace(/\./g, "");
  }
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}
