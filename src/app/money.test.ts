import { describe, expect, it } from "vitest";
import { formatter } from "./format";
import { assumed, FEW_PICKS, isNothing, mostRate, moneyText, said, shown, split, unitFor, ways, worst, worth } from "./money";
import { en } from "./i18n/en";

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

it("says no more than three figures of a daily sum, and builds the year from those", () => {
  const w = worth(3_888_123_456, 1, a);
  expect(w.perDay).toBe(16_200_000);
  expect(w.perYear).toBe(w.perDay * 250);
  expect(worth(4320 * 18.77, 1, { ...a, rate: 25_000 }).perDay).toBe(469_000);
});

describe("ways to walk less", () => {
  const slotting = { swaps: [{}] } as never;
  const metres = { walked: 1000, sShape: 900, sorted: 900, sortRule: "aisle-bay" as const, best: 700, batched: 400, slotted: 600, combined: 350, combinedUses: "carts+slots" as const };
  const batching = { available: true, tours: [], alreadyBatched: false };
  it("give what each one adds, carts and places on top of the shortest order", () => {
    expect(ways({ slotting, metres, batching }, 4)).toEqual({ sort: 100, order: 300, carts: 300, slots: 100, all: 650 });
  });
  it("give no number for one order on a cart, or without order numbers", () => {
    expect(ways({ slotting, metres, batching }, 1).carts).toBeNull();
    expect(ways({ slotting, metres, batching: { ...batching, available: false } }, 4).carts).toBeNull();
  });
  it("gives no number for places when no swap helps", () => {
    expect(ways({ metres, batching, slotting: { swaps: [] } as never }, 4).slots).toBeNull();
  });
  it("leave out what saves nothing", () => {
    const good = { ...metres, sorted: 1005, best: 995 };
    expect(ways({ slotting, metres: good, batching }, 4)).toMatchObject({ sort: null, order: null });
  });
});

it("keeps a small log in metres everywhere", () => {
  expect([unitFor(1999), unitFor(2000)]).toEqual(["m", "km"]);
});

it("makes no year out of a handful of picks", () => {
  expect(moneyText(en, { picks: FEW_PICKS - 1, days: 1 })).not.toContain("{year}");
  expect(moneyText(en, { picks: FEW_PICKS, days: 1 })).toContain("{year}");
  expect(moneyText(en, { picks: FEW_PICKS, days: 3 })).toContain("{days}");
});

it("makes no year out of a reading the person was stopped for", () => {
  const c = { picks: 4000, days: 1 };
  expect(moneyText(en, c, [{ kind: "deep-floor", level: "warn" }])).toContain("{year}");
  expect(moneyText(en, c, [{ kind: "long-trips", level: "stop" }])).not.toContain("{year}");
});

describe("when there is nothing to save", () => {
  it("goes by the share of the walk, not by metres", () => {
    // Six picks: 7 of 82 metres.
    expect(isNothing({ walked: 82, best: 74.9 })).toBe(false);
    expect(isNothing({ walked: 100_000, best: 99_100 })).toBe(true);
    expect(isNothing({ walked: 100_000, best: 98_900 })).toBe(false);
    expect(isNothing({ walked: 0, best: 0 })).toBe(true);
  });
  it("gives the order and the sort their number in a short log", () => {
    const metres = { walked: 82, sShape: 75, sorted: 74.9, sortRule: "aisle-bay" as const, best: 74.9, batched: 55, slotted: 74.9, combined: 55, combinedUses: "carts" as const };
    const w = ways({ metres, batching: { available: true, tours: [], alreadyBatched: false }, slotting: { swaps: [] } as never }, 4);
    expect([w.sort, w.order].map((v) => Math.round(v!))).toEqual([7, 7]);
  });
});

describe("one figure, one rounding", () => {
  it("shows walked as wasted and best added up", () => {
    // A trip: 1,432.4 walked, 492.6 at best. Rounded apart, 493 and 940 would make 1,433.
    expect(shown({ walked: 1432.4, best: 492.6 }, 1)).toEqual({ walked: 1432, wasted: 940, best: 492 });
    // 11,450 m: the headline and the counter get there by different sums.
    expect(shown({ walked: 60_000, best: 48_550.000001 }, 100).wasted).toBe(shown({ walked: 60_000, best: 48_549.999999 }, 100).wasted);
  });
  it("rounds parts so that they add up to the total as shown", () => {
    const legs = Array.from({ length: 9 }, (_, i) => 104 + (i % 3) * 0.45);
    const all = legs.reduce((a, b) => a + b, 0);
    expect(legs.reduce((a, b) => a + Math.round(b), 0)).not.toBe(Math.round(all));
    expect(split(legs, all, 1).reduce((a, b) => a + b, 0)).toBe(Math.round(all));
    expect(split([0.4, 0.4, 0.4], 1.2, 1).reduce((a, b) => a + b, 0)).toBe(1);
    expect(split([3, 5], 8, 1)).toEqual([3, 5]);
    expect(split([], 0, 1)).toEqual([]);
  });
  it("gives the same money for the same metres", () => {
    const b = { ...a, rate: 400 };
    // Both are shown as 129.1 km.
    expect(worth(said(129_050), 1, b).perDay).toBe(worth(said(129_149), 1, b).perDay);
    expect(worth(129_050, 1, b).perDay).not.toBe(worth(129_149, 1, b).perDay);
  });
});

it("knows how much an hour can cost at most, by currency", () => {
  expect(mostRate("EUR")).toBe(360);
  expect(mostRate("UZS")).toBe(500_000);
});

describe("where the waste is", () => {
  const places = [40, 260, 149, 151, 90, 70, 66, 55, 19].map((wasted, i) => ({ name: `${i}`, walked: wasted * 2, wasted }));
  it("adds up to the headline as it is shown", () => {
    const { top, rest } = worst(places, "wasted", 5, { walked: 1800, wasted: 900 }, 100);
    expect(top.map((p) => p.name)).toEqual(["1", "3", "2", "4", "5"]);
    const shown = (v: number) => Math.round(v / 100);
    expect(top.reduce((n, p) => n + shown(p.wasted), 0) + shown(rest!.wasted)).toBe(shown(900));
    expect(rest!.count).toBe(4);
  });
  it("puts places that would show as zero in the last row", () => {
    const small = [260, 90, 40, 30, 20, 10, 5].map((wasted, i) => ({ name: String(i), walked: 1000, wasted }));
    const { top, rest } = worst(small, "wasted", 5, { walked: 7000, wasted: 455 }, 100);
    expect(top).toHaveLength(2);
    expect(rest!.count).toBe(5);
  });
  it("has no last row when everything fits", () => expect(worst(places.slice(0, 6), "wasted", 5, { walked: 1520, wasted: 760 }, 100).rest).toBeNull());
});
