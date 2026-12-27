import type { Pick, Tour, TourOptions } from "../types";

const MINUTE = 60_000;
/** An order or cart that comes back after this long, with other work between, is a new trip. */
const BACK_AGAIN = 15 * MINUTE;
/** With nothing between, only a night's rest ends a trip. */
const OVERNIGHT = 8 * 60 * MINUTE;

/**
 * Picks to trips. A tour id wins over an order id, and an order id over gaps
 * in time. A row without the id falls back to the next rule by itself.
 *
 * Where a log can be read two ways, the reading with the shorter walk wins, so
 * that "walked at least this far" stays true:
 *   - a pause never cuts an order or a cart in two;
 *   - orders that one picker worked in turns (A, B, A, B) are one walk.
 *
 * Lines with the same time keep the order of the file, or the reverse of it
 * in a file that lists the newest first.
 */
export function buildTours(picks: Pick[], opts: TourOptions = { gapMin: 5 }): Tour[] {
  const clock = opts.clock !== false;
  const gap = clock ? opts.gapMin * MINUTE : OVERNIGHT;
  const byPicker = new Map<string, number[]>();
  for (let i = 0; i < picks.length; i++) {
    const list = byPicker.get(picks[i].picker);
    if (list) list.push(i);
    else byPicker.set(picks[i].picker, [i]);
  }
  const way = newestFirst(picks) ? -1 : 1;
  // Without names, two orders at once are two people.
  const named = byPicker.size > 1 || !byPicker.has("");

  const drafts: { name: string; tour: Tour }[] = [];
  for (const [picker, list] of byPicker) {
    list.sort((a, b) => picks[a].t - picks[b].t || way * (picks[a].row - picks[b].row));
    const keys = list.map((i) => (picks[i].tour ? `t${picks[i].tour}` : picks[i].order ? `o${picks[i].order}` : ""));
    keepTogether(list, keys, picks);
    const trips = cut(list, keys, picks, gap, clock);
    if (named) mergeInterleaved(trips);
    for (const { at } of trips) {
      const mine = at.map((k) => list[k]);
      const first = picks[mine[0]];
      drafts.push({
        name: first.tour || first.order,
        tour: { id: "", picker, start: first.t, end: picks[mine[mine.length - 1]].t, picks: mine, orders: [...new Set(mine.map((i) => picks[i].order).filter(Boolean))] },
      });
    }
  }

  drafts.sort((a, b) => a.tour.start - b.tour.start || way * (picks[a.tour.picks[0]].row - picks[b.tour.picks[0]].row));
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
  }
  return drafts.map((d) => d.tour);
}

/** True when the rows of the file run back in time. */
export function newestFirst(picks: { t: number; row: number }[]): boolean {
  let up = 0;
  let down = 0;
  for (let i = 1; i < picks.length; i++) {
    const d = (picks[i].t - picks[i - 1].t) * (picks[i].row - picks[i - 1].row);
    if (d > 0) up++;
    else if (d < 0) down++;
  }
  return down > up * 9;
}

/**
 * Times to the minute put the end of one order and the start of the next in
 * the same minute. Inside such a tie the lines of one order go together: first
 * the order that was going on, last the one that goes on.
 */
function keepTogether(list: number[], keys: string[], picks: Pick[]): void {
  for (let i = 0; i < list.length; ) {
    let j = i + 1;
    while (j < list.length && picks[list[j]].t === picks[list[i]].t) j++;
    if (j - i > 1 && new Set(keys.slice(i, j)).size > 1) {
      const rank = new Map<string, number>();
      for (let k = i; k < j; k++) if (!rank.has(keys[k])) rank.set(keys[k], rank.size + 1);
      const after = keys[j];
      if (after !== undefined && rank.has(after)) rank.set(after, Infinity);
      if (i > 0 && rank.has(keys[i - 1])) rank.set(keys[i - 1], 0);
      const block = list.slice(i, j).map((pick, k) => ({ pick, key: keys[i + k], k }));
      block.sort((a, b) => (a.key === b.key ? a.k - b.k : rank.get(a.key)! - rank.get(b.key)!));
      block.forEach((x, k) => {
        list[i + k] = x.pick;
        keys[i + k] = x.key;
      });
    }
    i = j;
  }
}

interface Trip {
  key: string;
  /** Places in the picker's day, ascending. */
  at: number[];
}

function cut(list: number[], keys: string[], picks: Pick[], gap: number, clock: boolean): Trip[] {
  const trips: Trip[] = [];
  const open = new Map<string, Trip>();
  for (let k = 0; k < list.length; k++) {
    const key = keys[k];
    let trip = open.get(key);
    if (trip) {
      const last = trip.at[trip.at.length - 1];
      const pause = picks[list[k]].t - picks[list[last]].t;
      const limit = key === "" ? gap : last < k - 1 && clock ? BACK_AGAIN : OVERNIGHT;
      if (pause > limit) trip = undefined;
    }
    if (!trip) {
      trip = { key, at: [] };
      open.set(key, trip);
      trips.push(trip);
    }
    trip.at.push(k);
  }
  return trips;
}

/** Joins orders whose lines alternate. Trips with an id of their own are left alone. */
function mergeInterleaved(trips: Trip[]): void {
  for (let i = 1; i < trips.length; ) {
    const [a, b] = [trips[i - 1], trips[i]];
    // Trips are in order of their first pick, so b starts inside a when a goes on after it.
    if (a.key[0] === "o" && b.key[0] === "o" && a.at[a.at.length - 1] > b.at[0]) {
      a.at = [...a.at, ...b.at].sort((x, y) => x - y);
      trips.splice(i, 1);
    } else i++;
  }
}
