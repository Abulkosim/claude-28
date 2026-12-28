import { describe, expect, it } from "vitest";
import { formatter, limited, parseNumber, withinLog, type Lang } from "./format";

const flat = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");
const en = formatter("en");
const ru = formatter("ru");
const uz = formatter("uz");
const zh = formatter("zh");

describe("metres", () => {
  it("switches from metres to kilometres at a kilometre", () => {
    expect(flat(en.metres(640).text)).toBe("640 m");
    expect(flat(en.metres(999.4).text)).toBe("999 m");
    expect(flat(en.metres(999.6).text)).toBe("1.0 km");
    expect(flat(en.metres(187_412).text)).toBe("187.4 km");
    expect(flat(en.metres(1_204_700).text)).toBe("1,205 km");
    expect(flat(en.metres(999_940).text)).toBe("999.9 km");
    expect(flat(en.metres(999_960).text)).toBe("1,000 km");
  });
  it("never lets a number and its unit part ways at a line end", () => {
    expect(en.metres(640).text).toBe("640\u00a0m");
  });
  it("keeps the unit apart", () => {
    expect(en.metres(187_412)).toMatchObject({ value: "187.4", unit: "km" });
  });
  it("can hold a column to one unit", () => {
    expect(flat(en.metres(1240, "m").text)).toBe("1,240 m");
    expect(flat(en.metres(640, "km").text)).toBe("0.6 km");
  });
  it("follows the language", () => {
    expect(flat(ru.metres(1_204_700).text)).toBe("1 205 км");
    expect(flat(uz.metres(61_200).text)).toBe("61,2 km");
    expect(flat(zh.metres(1_204_700).text)).toBe("1,205 公里");
  });
  it("never says minus zero", () => {
    for (const l of ["en", "ru", "uz", "zh"] as Lang[]) expect(formatter(l).metres(-0.2).value).toBe("0");
  });
});

describe("duration", () => {
  it("reads as hours and minutes", () => {
    expect(flat(en.duration(51_000))).toBe("14 h 10 min");
    expect(flat(en.duration(1500))).toBe("25 min");
    expect(flat(en.duration(40))).toBe("40 s");
    expect(flat(en.duration(0))).toBe("0 s");
    expect(flat(en.duration(3600))).toBe("1 h");
    expect(flat(ru.duration(51_000))).toBe("14 ч 10 мин");
  });
  it("carries a rounded minute into the hour", () => {
    expect(flat(en.duration(3599))).toBe("1 h");
    expect(flat(en.duration(59.7))).toBe("1 min");
  });
  it("drops minutes past 100 hours", () => {
    expect(flat(en.duration(100 * 3600 + 600))).toBe("100 h");
  });
});

describe("money and shares", () => {
  it("shows cents only when they matter", () => {
    expect(en.money(255.4, "EUR")).toBe("€255");
    expect(en.money(18, "EUR")).toBe("€18");
    expect(en.money(18.5, "EUR")).toBe("€18.50");
    expect(en.sum(87.94, "EUR")).toBe("€88");
    expect(en.sum(0.084, "EUR")).toBe("€0.08");
    expect(flat(ru.money(63_750, "EUR"))).toBe("63 750 €");
  });
  it("rounds a yearly sum to two figures", () => {
    expect(en.about(28_356, "EUR")).toBe("€28,000");
    expect(en.about(975, "EUR")).toBe("€980");
    expect(flat(uz.about(39_400_000, "UZS"))).toBe("39 000 000 soʻm");
    expect(en.about(0, "EUR")).toBe("€0");
  });
  it("gives a decimal to small shares only", () => {
    expect(en.percent(0.018)).toBe("1.8%");
    expect(en.percent(0.326)).toBe("33%");
    expect(en.percent(0.0999)).toBe("10%");
    expect(en.percent(0)).toBe("0%");
    expect(en.percent(1)).toBe("100%");
    expect(en.percent(0.9996)).toBe("99.9%");
    expect(flat(ru.percent(0.997))).toBe("99,7 %");
  });
});

describe("dates are wall-clock, read as UTC", () => {
  const t = Date.UTC(2025, 9, 14, 6, 2);
  it("does not shift with the machine's zone", () => {
    expect(en.time(t)).toBe("06:02");
    expect(en.time(Date.UTC(2025, 9, 14, 0, 5))).toBe("00:05");
    expect(en.date(t)).toBe("Tue 14 Oct");
    expect(en.dateLong(t)).toBe("14 October 2025");
  });
  it("writes Uzbek without the browser's help", () => {
    // Chrome has no Uzbek data. Node does, so this pins our own strings, not Node's.
    expect(uz.date(t)).toBe("Sesh, 14-okt");
    expect(uz.dateLong(t)).toBe("2025-yil 14-oktabr");
    expect(uz.percent(0.997)).toBe("99,7%");
    expect(flat(uz.money(18, "EUR"))).toBe("18 €");
    expect(flat(uz.money(12_000, "UZS"))).toBe("12 000 soʻm");
  });
  it("leaves the full stop to the sentence", () => {
    expect(flat(ru.dateLong(t))).toBe("14 октября 2025");
  });
  it("joins the first and last day", () => {
    expect(en.span(t, t + 3_600_000)).toBe("Tue 14 Oct");
    expect(en.span(t, t + 2 * 86_400_000)).toBe("Tue 14 Oct – Thu 16 Oct");
  });
});

describe("the ends of a log", () => {
  const midnight = Date.UTC(2026, 9, 13);
  it("keeps a shift that starts at midnight on its own day", () => {
    // The replay leaves the door 20 seconds before the first pick.
    const t = withinLog(midnight - 20_000, midnight, midnight + 3_600_000);
    expect(en.dateTime(t)).toBe("Tue 13 Oct, 00:00");
    expect(en.date(midnight)).toBe("Tue 13 Oct");
    expect(uz.dateTime(midnight)).toBe("Sesh, 13-okt, 00:00");
    expect(withinLog(midnight + 4_000_000, midnight, midnight + 3_600_000)).toBe(midnight + 3_600_000);
  });
  it("shows the year when the log runs over new year, or when asked", () => {
    const [a, b] = [Date.UTC(2025, 11, 30), Date.UTC(2026, 0, 2)];
    expect(en.span(a, b)).toBe("Tue 30 Dec 2025 – Fri 2 Jan 2026");
    expect(en.span(midnight, midnight)).toBe("Tue 13 Oct");
    expect(en.span(midnight, midnight, true)).toBe("Tue 13 Oct 2026");
    expect(uz.span(midnight, midnight, true)).toBe("Sesh, 13-okt 2026");
    expect(flat(ru.span(midnight, midnight, true))).toMatch(/2026$/);
    expect(zh.span(midnight, midnight, true)).toContain("2026年");
  });
});

it("says which limit a typed number hit", () => {
  expect(limited(60, 0.2, 12)).toEqual({ value: 12, hit: "most" });
  expect(limited(0, 0.4, 3)).toEqual({ value: 0.4, hit: "least" });
  expect(limited(1.2, 0.4, 3)).toEqual({ value: 1.2, hit: null });
});

describe("parseNumber", () => {
  it.each([
    ["1.2", 1.2],
    ["1,2", 1.2],
    ["0,125", 0.125],
    ["12 000", 12000],
    ["12,000", 12000],
    ["1,204.7", 1204.7],
    ["1.204,7", 1204.7],
    ["1 204,7", 1204.7],
    ["−3", -3],
    ["", null],
    [".", null],
    ["abc", null],
    ["3 m", null],
  ])("reads %j", (text, want) => expect(parseNumber(text)).toBe(want));
  it("reads back what it prints, in every language", () => {
    for (const l of ["en", "ru", "uz", "zh"] as Lang[]) for (const v of [1.2, 18, 0.75, 12000, 250]) expect(parseNumber(formatter(l).plain(v))).toBe(v);
  });
});
