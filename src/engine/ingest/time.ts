const DAY = 86_400_000;

// Zone suffixes are matched and ignored: the wall clock is what the picker saw.
const ZONE = String.raw`\s*(?:Z|[+-]\d{2}:?\d{2}|[+-]\d{2}|(?:UTC|GMT)(?:[+-]\d{1,2}(?::?\d{2})?)?|[A-Z]{3,5}|[A-Z][A-Za-z_]+\/[A-Z][A-Za-z_\/]+)?\s*(?:\[[^\]]*\]|\([^)]*\))?`;
const DATE = /^(\d{1,4})\s?([-./年])\s?(\d{1,2})\s?[-./月]\s?(\d{1,4})(?:日|\.(?=\s|$))?(?!\d)/;
const TIME = new RegExp(
  String.raw`^(?:[T\s,_-]*|\s*(?:at|um|à|в|о|a las|alle|om|kl\.?|soat|sa[aа]t)\s+)(上午|下午)?\s*(\d{1,2})([:.hч时])(\d{2})分?(?:[:.m](\d{2})秒?(?:[.,](\d{1,9}))?)?\s*([ap])?\.?\s?(?:m\.?)?${ZONE}$`,
  "i",
);
const COMPACT = /^((?:19|20)\d{2})(\d{2})(\d{2})(?:[T\s_-]?(\d{2}):?(\d{2}):?(\d{2})?(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
/** ddmmyyyy, only tried when the year first makes no sense. */
const COMPACT_DMY = /^(\d{2})(\d{2})((?:19|20)\d{2})(?:[T\s_-]?(\d{2}):?(\d{2}):?(\d{2})?)?$/;
/** "06:05:12 13/10/2026" */
const TIME_FIRST = /^(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?(?:\s?[ap]\.?m\.?)?)[\s,]+((?:\d{1,4}[-./ ]\s?\S|\p{L}{3,}\.?\s+\d).*)$/iu;
/** "Tue Oct 13 06:05:12 UZT 2026" */
const JAVA = /^(?:\p{L}+\s+)?(\p{L}{3,})\s+(\d{1,2})\s+(\d{1,2}:\d{2}:\d{2})\s+(?:[A-Z]\S*\s+)?(\d{4})$/u;
const HMS_TEXT = /^(\d{1,2})[.:](\d{2})(?:[.:](\d{2}))?$/;
const AMPM = /\d\s?[ap]\.?\s?m\b/i;
const NUMBER = /^\d+(?:[.,]\d+)?$/;
const NAMED_DMY = /^(\d{1,2})(?:st|nd|rd|th|\.)?[\s\-/.]+(\p{L}{3,12})\.?[\s\-/.,]+(\d{4}|\d{2})(?!\d)(?:\s?г\.?)?/u;
const NAMED_MDY = /^(\p{L}{3,12})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?!\d)/u;
const WEEKDAY = /^\p{L}{2,12}[.,]*\s*(?=\d{1,4}\s?[-./年]\s?\d|\d{1,2}[\s.-]+\p{L}{3,}|\p{L}{3,}\.?\s+\d)/u;

const MONTHS: string[] = [
  "jan|янв|ene|oca|yan|gen|sty|қаң",
  "feb|фев|fev|sub|lut|ақп",
  "mar|мар|mrz|maer|нау",
  "apr|апр|avr|abr|nis|kwi|сәу",
  "may|май|мая|mai|mag|maj|мам",
  "jun|июн|juin|haz|iyun|giu|cze|мау",
  "jul|июл|juil|tem|iyul|lug|lip|шіл",
  "aug|авг|aou|ago|avg|sie|там",
  "sep|сен|eyl|sen|set|wrz|қыр",
  "oct|окт|okt|eki|ott|paz|out|қаз",
  "nov|ноя|kas|noy|lis|қар",
  "dec|дек|dez|dic|ara|dek|gru|dez|жел",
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
  /** Rows that can only be read with the day first, and only with the month first. */
  dayFirstRows = 0;
  monthFirstRows = 0;
  label: string | null = null;

  private monthFirst = false;
  /** 060512, 60512, 0605 or 06.05.12: a clock written as digits. */
  private hms: "" | "hhmmss" | "hhmm" = "";
  /** Cells with AM or PM put the month first, the others the day: two exports pasted together. */
  private perCell = false;
  private kind: Kind = "";
  private sep = "";
  private a = 0;
  private b = 0;

  constructor(values: Iterable<string>, opts: { hms?: boolean } = {}) {
    const all = Array.isArray(values) ? (values as string[]) : [...values];
    if (opts.hms) this.hms = digitClock(all);

    let filled = 0;
    let good = 0;
    let dated = 0;
    let timed = 0;
    let nonMidnight = 0;
    let numeric = 0;
    let dayFirstVotes = 0;
    let monthFirstVotes = 0;
    let ampmRows = 0;
    let dmyRows = 0;
    const kinds = new Map<string, number>();
    for (const v of all) {
      const s = v.trim();
      if (!s) continue;
      filled++;
      const ok = this.read(s);
      const k = this.kind;
      if (k === "dmy") {
        dmyRows++;
        if (AMPM.test(s)) ampmRows++;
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
    this.dayFirstRows = dayFirstVotes;
    this.monthFirstRows = monthFirstVotes;
    // Whoever writes AM and PM nearly always writes the month first.
    const settled = dayFirstVotes + monthFirstVotes > 0;
    this.monthFirst = settled ? monthFirstVotes > dayFirstVotes : ampmRows > dmyRows * 0.5;
    this.perCell = ampmRows > dmyRows * 0.02 && ampmRows < dmyRows * 0.98;
    if (this.perCell && !settled) {
      this.monthFirstRows = ampmRows;
      this.dayFirstRows = dmyRows - ampmRows;
    }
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
    this.label = this.describe(top, !settled && ampmRows === 0);
  }

  private describe(key: string, unsettled: boolean): string | null {
    const sep = key.slice(3) === "年" ? "-" : key.slice(3);
    if (key.startsWith("ymd")) return `year${sep}month${sep}day`;
    if (key.startsWith("dmy")) {
      if (this.monthFirst) return `month${sep}day${sep}year`;
      return `day${sep}month${sep}year${unsettled ? " (assumed)" : ""}`;
    }
    if (key === "compactdmy") return "daymonthyear, no separators";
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

    const flipped = TIME_FIRST.exec(s);
    if (flipped) s = `${flipped[2]} ${flipped[1]}`;
    const weekday = WEEKDAY.exec(s);
    if (weekday) s = s.slice(weekday[0].length);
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
          const month = this.perCell ? AMPM.test(s) : this.monthFirst;
          this.day = month ? dayMs(c, a, b) : dayMs(c, b, a);
          // The other way round only where the column mixes both.
          if (Number.isNaN(this.day) && this.dayFirstRows > 0 && this.monthFirstRows > 0) this.day = month ? dayMs(c, b, a) : dayMs(c, a, b);
        } else this.kind = "";
      }
      if (!this.readClock(s.slice(m[0].length))) {
        this.kind = "";
        return false;
      }
      return this.finish();
    }

    if (NUMBER.test(s)) return this.readNumber(s);
    const comp = this.compact(s);
    if (comp) return this.readCompact(comp);

    const java = JAVA.exec(s);
    if (java) s = `${java[1]} ${java[2]}, ${java[4]} ${java[3]}`;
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

  /** Year, month, day and clock of a run of digits, in that order whatever the order in the text. */
  private compact(s: string): string[] | null {
    const m = COMPACT.exec(s);
    if (m && !Number.isNaN(dayMs(+m[1], +m[2], +m[3]))) return m;
    const d = COMPACT_DMY.exec(s);
    if (d && !Number.isNaN(dayMs(+d[3], +d[2], +d[1]))) {
      this.sep = "dmy";
      return [d[0], d[3], d[2], d[1], d[4], d[5], d[6]];
    }
    return m;
  }

  private readCompact(m: string[]): boolean {
    this.kind = "compact";
    this.day = dayMs(+m[1], +m[2], +m[3]);
    if (m[4] && !this.setTod(+m[4], +m[5], +(m[6] ?? 0))) return false;
    return !Number.isNaN(this.day);
  }

  private readHms(s: string): boolean {
    this.kind = "hms";
    const m = HMS_TEXT.exec(s);
    if (m) return this.setTod(+m[1], +m[2], +(m[3] ?? 0));
    if (!/^\d{1,6}$/.test(s)) {
      this.kind = "";
      return false;
    }
    const p = this.hms === "hhmm" ? `${s.padStart(4, "0")}00` : s.padStart(6, "0");
    return this.setTod(+p.slice(0, 2), +p.slice(2, 4), +p.slice(4, 6));
  }

  private readNumber(s: string): boolean {
    const whole = /[.,]/.test(s) ? s.search(/[.,]/) : s.length;
    if (whole === s.length && (whole === 8 || whole === 12 || whole === 14)) {
      const c = this.compact(s);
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

/** How a column writes a clock as bare digits, or "" when it doesn't. SAP prints 06:05:12 as 060512. */
export function digitClock(values: string[]): "" | "hhmmss" | "hhmm" {
  let n = 0;
  let long = 0;
  let short = 0;
  let four = 0;
  for (const v of values) {
    const s = v.trim();
    if (!s) continue;
    n++;
    const m = HMS_TEXT.exec(s);
    if (m) {
      if (+m[1] < 24 && +m[2] < 60 && +(m[3] ?? 0) < 60) {
        long++;
        short++;
        four++;
      }
      continue;
    }
    if (!/^\d{1,6}$/.test(s)) continue;
    const x = Number(s);
    if (x < 240000 && x % 100 < 60 && Math.floor(x / 100) % 100 < 60) long++;
    if (s.length <= 4 && x < 2400 && x % 100 < 60) short++;
    if (s.length === 4 || s.length === 3) four++;
  }
  if (!n) return "";
  if (short >= n * 0.98 && four >= n * 0.9) return "hhmm";
  return long >= n * 0.95 ? "hhmmss" : "";
}

/**
 * The reader for a time column. `beside`: there is a date column, so the
 * digits 080029 are the clock 08:00:29 and not the number of a day.
 */
export function clockReader(values: string[], beside: boolean): TimeReader {
  const plain = new TimeReader(values);
  // Nothing to fix when the cells already read as dates or clocks.
  if (plain.fit > 0 && plain.numeric < 0.5 && plain.withDate < 0.5) return plain;
  const digits = digitClock(values);
  if (!digits) return plain;
  // Alone, digits are a clock when they fit better than anything else.
  if (!beside && plain.fit >= 0.95) return plain;
  return new TimeReader(values, { hms: true });
}
