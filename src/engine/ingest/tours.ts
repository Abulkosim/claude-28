import type { Pick, Tour, TourOptions } from "../types";

const HOUR = 3_600_000;

/**
 * Picks to trips. A tour id wins over an order id, and an order id over gaps
 * in time. A row without the id falls back to the next rule by itself.
 *
 * An order that comes back after `gapMin` is a second trip. Tour ids get more
 * room, since a picker may pause in the middle of a long wave, but a cart
 * number used again hours later (or the next day) is a new trip.
 */
export function buildTours(picks: Pick[], opts: TourOptions = { gapMin: 5 }): Tour[] {
  const gap = opts.gapMin * 60_000;
  const byPicker = new Map<string, number[]>();
  for (let i = 0; i < picks.length; i++) {
    const list = byPicker.get(picks[i].picker);
    if (list) list.push(i);
    else byPicker.set(picks[i].picker, [i]);
  }

  const drafts: { name: string; tour: Tour }[] = [];
  for (const [picker, list] of byPicker) {
    list.sort((a, b) => picks[a].t - picks[b].t || picks[a].row - picks[b].row);
    const open = new Map<string, { name: string; tour: Tour }>();
    for (const i of list) {
      const p = picks[i];
      const key = p.tour ? `t${p.tour}` : p.order ? `o${p.order}` : "";
      const limit = p.tour ? Math.max(gap, 4 * HOUR) : gap;
      let d = open.get(key);
      if (!d || p.t - d.tour.end > limit) {
        d = { name: p.tour || p.order, tour: { id: "", picker, start: p.t, end: p.t, picks: [], orders: [] } };
        open.set(key, d);
        drafts.push(d);
      }
      d.tour.end = p.t;
      d.tour.picks.push(i);
    }
  }

  drafts.sort((a, b) => a.tour.start - b.tour.start || picks[a.tour.picks[0]].row - picks[b.tour.picks[0]].row);
  const taken = new Set(drafts.map((d) => d.name));
  const used = new Set<string>();
  const next = new Map<string, number>();
  for (const { name, tour } of drafts) {
    const base = name || tour.picker || "trip";
    let id = name;
    if (!name || used.has(name)) {
      let n = next.get(base) ?? (name ? 2 : 1);
      do id = `${base} #${n++}`;
      while (used.has(id) || taken.has(id));
      next.set(base, n);
    }
    used.add(id);
    tour.id = id;
    const orders = new Set<string>();
    for (const i of tour.picks) if (picks[i].order) orders.add(picks[i].order);
    tour.orders = [...orders];
  }
  return drafts.map((d) => d.tour);
}
