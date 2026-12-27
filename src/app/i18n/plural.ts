import { formatter, type Lang } from "../format";

type Forms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

/** Per-language helpers for the dictionaries. `n(5, {one, other})` gives "5 orders", with the number formatted and held to its noun. */
export function words(lang: Lang) {
  const f = formatter(lang);
  const rules = new Intl.PluralRules(f.locale);
  const pick = (v: number, forms: Forms) => forms[rules.select(v)] ?? forms.other;
  return {
    int: f.int,
    /** Decimals only when there are any. */
    plain: f.plain,
    pick,
    n: (v: number, forms: Forms) => `${f.int(v)}\u00a0${pick(v, forms)}`,
  };
}
