import type { Pick as Line, Swap } from "../engine/types";
import { copyText } from "./copy";
import type { Lang } from "./format";
import type { Dict } from "./i18n";
import { split } from "./money";
import type { Counted } from "./seam";
import { tripRows, tripTotals } from "./trip";

type Row = (string | number)[];

/** A text cell that begins like a formula would be run by a spreadsheet. */
const cell = (v: string | number, sep: string) => {
  if (typeof v === "number") return String(v);
  const s = /^[=+\-@\t]/.test(v) ? `'${v}` : v;
  return s.includes(sep) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The byte-order mark tells Excel that it is UTF-8. It cuts at the list mark of the reader's own country. */
export function sheet(rows: Row[], lang: Lang): string {
  const sep = lang === "ru" || lang === "uz" ? ";" : ",";
  return `\ufeff${rows.map((r) => `${r.map((v) => cell(v, sep)).join(sep)}\r\n`).join("")}`;
}

/** What lies at both places of each swap at the moment it is made: the swaps above it have moved things already. */
export function itemsMoved(swaps: readonly { a: string; b: string }[], picks: readonly { loc: string; sku: string }[]): { a: string; b: string }[] {
  const wanted = new Set(swaps.flatMap((s) => [s.a, s.b]));
  const seen = new Map<string, Map<string, number>>();
  for (const { loc, sku } of picks) {
    if (!sku || !wanted.has(loc)) continue;
    const at = seen.get(loc) ?? seen.set(loc, new Map()).get(loc)!;
    at.set(sku, (at.get(sku) ?? 0) + 1);
  }
  const names = new Map([...seen].map(([loc, items]) => [loc, name([...items].sort((x, y) => y[1] - x[1]).map(([sku]) => sku))]));
  return swaps.map(({ a, b }) => {
    const now = { a: names.get(a) ?? "", b: names.get(b) ?? "" };
    names.set(a, now.b);
    names.set(b, now.a);
    return now;
  });
}
const MOST = 3;
const name = (skus: string[]) => skus.slice(0, MOST).join(" / ") + (skus.length > MOST ? ` +${skus.length - MOST}` : "");

/** Metres of each swap, whole, adding up to what they save together. */
export const swapMetres = (swaps: readonly Swap[]) => split(swaps.map((s) => s.gain), swaps.reduce((n, s) => n + s.gain, 0), 1);

export function swapList({ input, result }: Pick<Counted, "input" | "result">, t: Dict): Row[] {
  const { swaps } = result.slotting;
  const items = itemsMoved(swaps, input.picks);
  const metres = swapMetres(swaps);
  let total = 0;
  return [t.lists.swaps, ...swaps.map((s, i) => [i + 1, s.a, items[i].a, s.aVisits, s.b, items[i].b, s.bVisits, metres[i], (total += metres[i])])];
}

/** Every trip in its best order, with the way back to the door as its last row. */
export function bestOrders({ input, result, shift }: Pick<Counted, "input" | "result" | "shift">, t: Dict): Row[] {
  const out: Row[] = [t.lists.stops];
  const totals = tripTotals(result);
  input.tours.forEach((tour, k) => {
    tripRows(shift, k, "best", totals[k]).forEach(({ at, metres }, i) => {
      const p: Line | null = at === null ? null : input.picks[tour.picks[at]];
      out.push([tour.id, tour.picker, p ? i + 1 : "", p ? p.loc : t.trips.toDoor, p?.sku ?? "", p?.order ?? "", metres]);
    });
  });
  return out;
}

/** In a frame a download can be blocked without a word, so there the list is copied instead, with tabs, which a sheet takes as columns. */
export async function save(rows: Row[], fileName: string, lang: Lang, framed: boolean): Promise<"saved" | "copied" | "blocked"> {
  if (framed) return (await copyText(rows.map((r) => r.map((v) => cell(v, "\t")).join("\t")).join("\n"))) ? "copied" : "blocked";
  const url = URL.createObjectURL(new Blob([sheet(rows, lang)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fileName}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "saved";
}
