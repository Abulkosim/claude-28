import { expect, it } from "vitest";
import { formatter, type Lang } from "./format";
import { headline } from "./headline";
import { DICTS } from "./i18n";

const say = (lang: Lang, walked: number, best: number) => {
  const h = headline(DICTS[lang], formatter(lang), { metres: { walked, best }, counts: { days: 1 } } as never);
  return `${h.first} ${h.second} ${h.over}`;
};
const LANGS: Lang[] = ["en", "ru", "uz", "zh"];

it("tells a short log what it wasted", () => {
  for (const l of LANGS) expect(say(l, 82, 74.9)).toContain(DICTS[l].verdict.wasted);
});
it("calls the shortest way almost so, and says within how much, in every language", () => {
  expect(say("en", 10_000, 9_957)).toBe("This shift walked almost the shortest way. It walked {walked}, within {over} of the shortest. 0.5%");
  for (const l of LANGS) {
    expect(DICTS[l].verdict.almostSize).toContain("{over}");
    expect(say(l, 10_000, 9_957)).toContain(DICTS[l].verdict.almostTitle(1));
    expect(say(l, 10_000, 10_000)).toContain(DICTS[l].verdict.noneTitle(1));
  }
});
