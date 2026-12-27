const DAY = 86_400_000;

// Zone suffixes are matched and ignored: the wall clock is what the picker saw.
const ZONE = String.raw`\s*(?:Z|[+-]\d{2}:?\d{2}|[+-]\d{2}|(?:UTC|GMT)(?:[+-]\d{1,2}(?::?\d{2})?)?|[A-Z]{3,5})?\s*(?:\[[^\]]*\])?`;
const DATE = /^(\d{1,4})\s?([-./年])\s?(\d{1,2})\s?[-./月]\s?(\d{1,4})日?(?!\d)/;
const TIME = new RegExp(
  String.raw`^[T\s,_-]*(上午|下午)?\s*(\d{1,2})([:.hч时])(\d{2})分?(?:[:.m](\d{2})秒?(?:[.,](\d{1,9}))?)?\s*([ap])?\.?\s?(?:m\.?)?${ZONE}$`,
  "i",
);
const COMPACT = /^((?:19|20)\d{2})(\d{2})(\d{2})(?:[T\s_-]?(\d{2}):?(\d{2}):?(\d{2})?)?$/;
const NUMBER = /^\d+(?:[.,]\d+)?$/;
const NAMED_DMY = /^(\d{1,2})(?:st|nd|rd|th|\.)?[\s\-/.]+(\p{L}{3,12})\.?[\s\-/.,]+(\d{4}|\d{2})(?!\d)(?:\s?г\.?)?/u;
const NAMED_MDY = /^(\p{L}{3,12})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?!\d)/u;
const WEEKDAY = /^\p{L}{2,12}\.?,\s+(?=\d|\p{L})/u;

const MONTHS: string[] = [
  "jan|янв|ene|oca|yan",
  "feb|фев|fev|sub",
  "mar|мар|mrz|maer",
  "apr|апр|avr|abr|nis",
  "may|май|мая|mai",
  "jun|июн|juin|haz|iyun",
  "jul|июл|juil|tem|iyul",
  "aug|авг|aou|ago|avg",
  "sep|сен|eyl|sen",
  "oct|окт|okt|eki",
  "nov|ноя|kas|noy",
  "dec|дек|dez|dic|ara|dek",
];
function monthOf(name: string): number {
  const s = name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace("й", "и");
  for (let m = 0; m < 12; m++) {
    for (const p of MONTHS[m].split("|")) if (s.startsWith(p.normalize("NFD").replace(/\p{M}/gu, ""))) return m + 1;
  }
  return 0;
}

function dayMs(y: number, m: number, d: number): number {
  if (y < 100) y += y < 70 ? 2000 : 1900;
  if (y < 1899 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return NaN;
  const t = Date.UTC(y, m - 1, d);
  return new Date(t).getUTCDate() === d ? t : NaN;
}

type Kind = "ymd" | "dmy" | "named" | "compact" | "sec" | "ms" | "serial" | "time" | "hms" | "";

/**
 * Reads one column of timestamps. The order of day and month is decided once,
 * from the whole column. After `read(s)` returns true, `day` is midnight of
 * the date in epoch ms (NaN when the text has no date) and `tod` the time of
 * day in ms (NaN when the text has no time).
 */
export class TimeReader {
  day = NaN;
  tod = NaN;
  /** Share of the non-empty values that read as a date or a time. */
  fit = 0;
  /** Share of the readable values that carry a date, a time of day, and a plain number. */
  withDate = 0;
  withTime = 0;
  numeric = 0;
  /** Every time of day is exactly midnight. */
  midnightOnly = false;
  label: string | null = null;

  private monthFirst = false;
  private hms = false;
  private kind: Kind = "";
  private sep = "";
  private a = 0;
  private b = 0;

  constructor(values: Iterable<string>, opts: { hms?: boolean } = {}) {
    const all = Array.isArray(values) ? (values as string[]) : [...values];
    if (opts.hms) {
      // Some systems (SAP) write 06:05:12 as 060512 beside a date column.
      let ok = 0;
      let n = 0;
      for (const v of all) {
        const s = v.trim();
        if (!s) continue;
        n++;
        if (/^\d{1,6}$/.test(s) && Number(s.slice(-2)) < 60 && Math.floor(Number(s) / 100) % 100 < 60 && Number(s) < 240000) ok++;
      }
      this.hms = n > 0 && ok >= n * 0.95;
    }

    let filled = 0;
    let good = 0;
    let dated = 0;
    let timed = 0;
    let nonMidnight = 0;
    let numeric = 0;
    let dayFirstVotes = 0;
    let monthFirstVotes = 0;
    const kinds = new Map<string, number>();
    for (const v of all) {
      const s = v.trim();
      if (!s) continue;
      filled++;
      const ok = this.read(s);
      const k = this.kind;
      if (k === "dmy") {
        if (this.a > 12 && this.b <= 12) dayFirstVotes++;
        else if (this.b > 12 && this.a <= 12) monthFirstVotes++;
      }
      // A month-first value is not readable until the column is settled, but it still counts.
      const readable = ok || (k === "dmy" && this.a <= 12 && this.b <= 31);
      if (!readable) continue;
      good++;
      if (k !== "time" && k !== "hms") dated++;
      if (!Number.isNaN(this.tod)) {
        timed++;
        if (this.tod !== 0) nonMidnight++;
      }
      if (k === "sec" || k === "ms" || k === "serial" || k === "compact") numeric++;
      const key = k + this.sep;
      kinds.set(key, (kinds.get(key) ?? 0) + 1);
    }
    this.monthFirst = monthFirstVotes > dayFirstVotes;
    this.fit = filled ? good / filled : 0;
    this.withDate = good ? dated / good : 0;
    this.withTime = good ? timed / good : 0;
    this.numeric = good ? numeric / good : 0;
    this.midnightOnly = timed > 0 && nonMidnight === 0;

    let top = "";
    let topCount = 0;
    for (const [k, c] of kinds) {
      if (c > topCount) {
        top = k;
        topCount = c;
      }
    }
    this.label = this.describe(top, dayFirstVotes + monthFirstVotes === 0);
  }

  private describe(key: string, unsettled: boolean): string | null {
    const sep = key.slice(3) === "年" ? "-" : key.slice(3);
    if (key.startsWith("ymd")) return `year${sep}month${sep}day`;
    if (key.startsWith("dmy")) {
      if (this.monthFirst) return `month${sep}day${sep}year`;
      return `day${sep}month${sep}year${unsettled ? " (assumed)" : ""}`;
    }
    switch (key as Kind) {
      case "named":
        return "date with the month as a word";
      case "compact":
        return "yearmonthday, no separators";
      case "sec":
        return "Unix seconds";
      case "ms":
        return "Unix milliseconds";
      case "serial":
        return "Excel day numbers";
      case "time":
      case "hms":
        return "time only, no date";
      default:
        return null;
    }
  }

  read(raw: string): boolean {
    let s = raw.trim();
    this.day = NaN;
    this.tod = NaN;
    this.kind = "";
    this.sep = "";
    if (!s) return false;
    if (this.hms) return this.readHms(s);

    const m = DATE.exec(s);
    if (m) {
      const a = +m[1];
      const b = +m[3];
      const c = +m[4];
      this.sep = m[2];
      if (m[1].length === 4) {
        this.kind = "ymd";
        this.day = m[4].length <= 2 ? dayMs(a, b, c) : NaN;
      } else {
        this.kind = "dmy";
        this.a = a;
        this.b = b;
        if (m[1].length <= 2 && m[4].length !== 3 && m[4].length !== 1) {
          this.day = this.monthFirst ? dayMs(c, a, b) : dayMs(c, b, a);
        } else this.kind = "";
      }
      if (!this.readClock(s.slice(m[0].length))) {
        this.kind = "";
        return false;
      }
      return this.finish();
    }

    if (NUMBER.test(s)) return this.readNumber(s);
    const comp = COMPACT.exec(s);
    if (comp) return this.readCompact(comp);

    const wd = WEEKDAY.exec(s);
    if (wd) s = s.slice(wd[0].length);
    const n1 = NAMED_DMY.exec(s);
    const n2 = n1 ? null : NAMED_MDY.exec(s);
    const n = n1 ?? n2;
    if (n) {
      const month = monthOf(n1 ? n[2] : n[1]);
      this.kind = "named";
      this.day = dayMs(+n[3], month, +(n1 ? n[1] : n[2]));
      return this.readClock(s.slice(n[0].length)) && this.finish();
    }

    // Time only. "12.50" is a number, not ten to one, so a dot needs a date before it.
    const t = TIME.exec(s);
    if (t && t[3] !== ".") {
      this.kind = "time";
      return this.readClock(s) && !Number.isNaN(this.tod);
    }
    return false;
  }

  /** The dates 1899-12-30, 1900-01-01 and the like are what Excel and 1C print for a bare time. */
  private finish(): boolean {
    if (Number.isNaN(this.day)) return false;
    if (this.day < Date.UTC(1905, 0, 1) && !Number.isNaN(this.tod)) {
      this.day = NaN;
      this.kind = "time";
      this.sep = "";
    }
    return true;
  }

  private readClock(rest: string): boolean {
    if (!rest.trim()) return true;
    const m = TIME.exec(rest);
    if (!m) return false;
    let h = +m[2];
    const min = +m[4];
    const sec = m[5] ? +m[5] : 0;
    const half = m[1] ? (m[1] === "下午" ? "p" : "a") : m[7]?.toLowerCase();
    if (half) {
      if (h > 12) return m[1] !== undefined && h < 24 ? this.setTod(h, min, sec, m[6]) : false;
      h = (h % 12) + (half === "p" ? 12 : 0);
    }
    return this.setTod(h, min, sec, m[6]);
  }

  private setTod(h: number, min: number, sec: number, frac?: string): boolean {
    if (min > 59 || sec > 59 || h > 24 || (h === 24 && min + sec > 0)) return false;
    this.tod = (h * 3600 + min * 60 + sec) * 1000 + (frac ? Math.floor(Number(`0.${frac}`) * 1000 + 1e-6) : 0);
    return true;
  }

  private readCompact(m: RegExpExecArray): boolean {
    this.kind = "compact";
    this.day = dayMs(+m[1], +m[2], +m[3]);
    if (m[4] && !this.setTod(+m[4], +m[5], +(m[6] ?? 0))) return false;
    return !Number.isNaN(this.day);
  }

  private readHms(s: string): boolean {
    if (!/^\d{1,6}$/.test(s)) return false;
    const p = s.padStart(6, "0");
    this.kind = "hms";
    return this.setTod(+p.slice(0, 2), +p.slice(2, 4), +p.slice(4, 6));
  }

  private readNumber(s: string): boolean {
    const whole = /[.,]/.test(s) ? s.search(/[.,]/) : s.length;
    if (whole === s.length && (whole === 8 || whole === 12 || whole === 14)) {
      const c = COMPACT.exec(s);
      return !!c && this.readCompact(c);
    }
    const x = Number(s.replace(",", "."));
    let ms = NaN;
    if (whole >= 9 && whole <= 10 && x >= 6e8 && x < 4.2e9) {
      this.kind = "sec";
      ms = Math.round(x * 1000);
    } else if (whole >= 12 && whole <= 13 && x >= 6e11 && x < 4.2e12) {
      this.kind = "ms";
      ms = Math.floor(x);
    } else if (whole === 16) {
      this.kind = "ms";
      ms = Math.floor(x / 1000);
    } else if (x >= 20000 && x < 80000) {
      this.kind = "serial";
      ms = Math.round((x - 25569) * 86400) * 1000;
      if (whole === s.length) {
        this.day = ms;
        return true;
      }
    } else if (x < 1 && whole < s.length) {
      this.kind = "time";
      this.tod = (Math.round(x * 86400) % 86400) * 1000;
      return true;
    }
    if (Number.isNaN(ms)) return false;
    this.day = Math.floor(ms / DAY) * DAY;
    this.tod = ms - this.day;
    return true;
  }
}
