import { depotStop, distance } from "../layout";
import type { Layout, Pick, Stop, Tour, TourOptions, TripRule, TripSummary } from "../types";

const MINUTE = 60_000;
/** An order or cart that comes back after this long, with other work between, is a new trip. */
const BACK_AGAIN = 15 * MINUTE;
/** The same for a cart: nobody leaves one standing to walk whole trips with another. */
const CART_AGAIN = 5 * MINUTE;
/** With nothing between, only a night's rest ends a trip. */
const OVERNIGHT = 8 * 60 * MINUTE;
/** The pauses that end a trip, when nobody says otherwise. */
const GAP = { pauses: 5, "trip-column-pauses": 20 };

/** Metres a second. Nobody goes to the door and back faster than this. */
export const TOP_SPEED = 2;
/** How fast people walk between two picks, a little on the quick side. */
const WALK = 1.3;
/** Orders are not joined past these: that would be a whole shift, not a cart. */
const FULL_CART = { picks: 150, ms: 2 * 60 * MINUTE };
/** Longer than this is a shift, not a walk. */
export const LONGEST = { picks: 300, ms: 2 * 60 * MINUTE };

interface Floor {
  layout: Layout;
  stops: Record<string, Stop>;
}

/** Another rule that the log fits as well as the one used. */
export interface OtherReading {
  rule: TripRule;
  trips: number;
}

/** The trips as `prepare` needs them. */
export interface Trips {
  tours: Tour[];
  summary: TripSummary;
  /** Null when the log leaves no doubt, or when the person chose the rule. */
  other: OtherReading | null;
}

/** Picks to trips. See `TripRule` for the rules and `cutTrips` for how one is chosen. */
export function buildTours(picks: Pick[], opts: TourOptions = {}, floor?: Floor): Tour[] {
  return cutTrips(picks, opts, floor).tours;
}

/**
 * Picks to trips, with a summary to check them by.
 *
 * Left to itself, a trip column wins over orders, and orders over pauses.
 * Where a log can be read two ways, the clock decides: a trip number that
 * comes back after a stop at the door is used again, and orders with no time
 * to go to the door between them share a cart. Without a floor there are no
 * distances, so only pauses and orders picked in turns count.
 *
 * Lines with the same time keep the order of the file, or the reverse of it
 * in a file that lists the newest first.
 */
export function cutTrips(picks: Pick[], opts: TourOptions = {}, floor?: Floor): Trips {
  const clock = opts.clock !== false;
  const day = readDay(picks, clock, floor);
  const { trip, order } = day;

  const cuts = new Map<TripRule, Trip[][]>();
  const cutBy = (rule: TripRule): Trip[][] => {
    let c = cuts.get(rule);
    if (!c) cuts.set(rule, (c = cutAll(day, rule, gapOf(rule, opts))));
    return c;
  };
  const count = (rule: TripRule) => cutBy(rule).reduce((n, t) => n + t.length, 0);

  const open: TripRule[] = [];
  if (trip) open.push("trip-column", ...(clock ? (["trip-column-pauses"] as const) : []));
  // Without names, two orders at once are two people.
  if (order) open.push("orders", ...(day.named ? (["orders-chained"] as const) : []));
  if (clock || !open.length) open.push("pauses");

  let rule: TripRule;
  let other: OtherReading | null = null;
  const chosen = opts.rule !== undefined && opts.rule !== "auto" && open.includes(opts.rule);
  if (chosen) rule = opts.rule as TripRule;
  else if (trip) {
    rule = "trip-column";
    if (clock) {
      const [whole, split] = [count("trip-column"), count("trip-column-pauses")];
      if (split >= whole * 1.5) rule = "trip-column-pauses";
      // A cart left standing over lunch now and then is no reason to doubt the column.
      if (split > whole * 1.2) other = rule === "trip-column" ? { rule: "trip-column-pauses", trips: split } : { rule: "trip-column", trips: whole };
    }
  } else if (order && day.named) {
    const [single, chained] = [count("orders"), count("orders-chained")];
    rule = single === chained ? "orders" : "orders-chained";
    if (day.joined > chained * 0.05) other = { rule: "orders", trips: single };
  } else rule = order ? "orders" : "pauses";

  const cut = cutBy(rule);
  const tours = named(picks, day, cut);
  const gapMin = rule === "pauses" || rule === "trip-column-pauses" ? gapOf(rule, opts) : null;
  return { tours, other, summary: { ...shape(picks, tours, clock), rule, auto: !chosen, gapMin, choices: open.map((r) => ({ rule: r, trips: count(r) })) } };
}

const gapOf = (rule: TripRule, { gapMin }: TourOptions): number => gapMin ?? (rule === "trip-column-pauses" ? GAP["trip-column-pauses"] : GAP.pauses);

export const middle = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0;

function shape(picks: Pick[], tours: Tour[], clock: boolean): Shape {
  const lasting = tours.map((t) => t.end - t.start);
  const long = tours.filter((t, i) => (clock && lasting[i] > LONGEST.ms) || t.picks.length > LONGEST.picks);
  return {
    trips: tours.length,
    picksPerTrip: middle(tours.map((t) => t.picks.length)),
    minutesPerTrip: clock ? Math.round(middle(lasting) / 6000) / 10 : null,
    ordersPerTrip: middle(tours.map((t) => t.orders.length)),
    outside: picks.length ? long.reduce((n, t) => n + t.picks.length, 0) / picks.length : 0,
  };
}
type Shape = Omit<TripSummary, "rule" | "auto" | "gapMin" | "choices">;

/** The log by picker, in the order of the clock. */
interface Day {
  picks: Pick[];
  lists: Map<string, number[]>;
  clock: boolean;
  /** People can be told apart. */
  named: boolean;
  /** There are trip numbers, and order numbers. */
  trip: boolean;
  order: boolean;
  /** 1 or -1: the way the file runs. */
  way: number;
  /** Times are whole seconds or whole minutes, so a pause can be this much longer than it looks. */
  grain: number;
  floor: Floor | null;
  /** Trips saved by joining orders that follow each other too closely. Set by the rule "orders-chained". */
  joined: number;
}

function readDay(picks: Pick[], clock: boolean, floor?: Floor): Day {
  const lists = new Map<string, number[]>();
  for (let i = 0; i < picks.length; i++) {
    const list = lists.get(picks[i].picker);
    if (list) list.push(i);
    else lists.set(picks[i].picker, [i]);
  }
  const way = newestFirst(picks) ? -1 : 1;
  for (const list of lists.values()) list.sort((a, b) => picks[a].t - picks[b].t || way * (picks[a].row - picks[b].row));
  return {
    picks,
    lists,
    clock,
    named: lists.size > 1 || !lists.has(""),
    trip: picks.some((p) => p.tour),
    order: picks.some((p) => p.order),
    way,
    grain: grainOf(picks),
    floor: (clock && floor) || null,
    joined: 0,
  };
}

export const grainOf = (picks: Pick[]): number => (picks.every((p) => p.t % MINUTE === 0) ? MINUTE : 1000);

/** The trips of each picker, in the order of `day.lists`. The lists themselves are only read. */
function cutAll(day: Day, rule: TripRule, gapMin: number): Trip[][] {
  const { picks, lists, clock } = day;
  const byTrip = rule === "trip-column" || rule === "trip-column-pauses";
  const all: { list: number[]; trips: Trip[] }[] = [];
  const pauses = rule === "trip-column-pauses";
  for (const sorted of lists.values()) {
    const list = [...sorted];
    const keys = list.map((i) => (byTrip && picks[i].tour ? `t${picks[i].tour}` : rule !== "pauses" && picks[i].order ? `o${picks[i].order}` : ""));
    keepTogether(list, keys, picks);
    const gap = clock ? (rule === "pauses" ? gapMin : GAP.pauses) * MINUTE : OVERNIGHT;
    const trips = cut(list, keys, picks, gap, clock);
    if (day.named && rule !== "orders") mergeInterleaved(trips);
    all.push({ list, trips });
  }
  if (pauses) {
    const slow = day.floor ? handling(movesIn(all, picks), day.floor).slow : 0;
    for (const x of all) x.trips = x.trips.flatMap((t) => splitAtDoor(t, x.list, day, gapMin * MINUTE, slow)).sort((a, b) => a.at[0] - b.at[0]);
  }
  if (day.named && day.floor && rule !== "orders" && rule !== "pauses") joinChained(all, day, day.floor);
  return all.map(({ list, trips }) => trips.map((t) => ({ ...t, at: t.at.map((k) => list[k]) })));
}

/** Gives every trip its name: the number in the log, or the picker and a count. */
function named(picks: Pick[], day: Day, cut: Trip[][]): Tour[] {
  const pickers = [...day.lists.keys()];
  const drafts: { name: string; tour: Tour }[] = [];
  cut.forEach((trips, i) => {
    for (const { key, at } of trips) {
      drafts.push({
        name: key.slice(1),
        tour: { id: "", picker: pickers[i], start: picks[at[0]].t, end: picks[at[at.length - 1]].t, picks: at, orders: [...new Set(at.map((p) => picks[p].order).filter(Boolean))] },
      });
    }
  });
  drafts.sort((a, b) => a.tour.start - b.tour.start || day.way * (picks[a.tour.picks[0]].row - picks[b.tour.picks[0]].row));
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
      const limit = key === "" ? gap : last < k - 1 && clock ? (key[0] === "t" ? CART_AGAIN : BACK_AGAIN) : OVERNIGHT;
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

/** Every step from one pick to the next inside a trip. */
const movesIn = (all: { list: number[]; trips: Trip[] }[], picks: Pick[]): Move[] =>
  all.flatMap(({ list, trips }) => trips.flatMap(({ at }) => at.slice(1).map((k, i) => ({ a: picks[list[at[i]]], b: picks[list[k]] }))));

/** Metres straight on, and metres through the door. */
function legs({ layout, stops }: Floor, a: Pick, b: Pick): { straight: number; door: number } {
  const door = depotStop(layout);
  const [from, to] = [stops[a.loc], stops[b.loc]];
  return { straight: distance(layout, from, to), door: distance(layout, from, door) + distance(layout, door, to) };
}

const walkMs = (metres: number, speed = WALK): number => (metres / speed) * 1000;

type Move = { a: Pick; b: Pick };

/** What a pick takes besides the walk to it, as the log shows it, in ms: the usual, and the slow ones (three in ten take longer). */
function handling(moves: Move[], floor: Floor): { usual: number; slow: number } {
  const rests = moves
    .filter(({ a, b }) => b.t - a.t < BACK_AGAIN)
    .map(({ a, b }) => Math.max(0, b.t - a.t - walkMs(legs(floor, a, b).straight)))
    .sort((a, b) => a - b);
  if (rests.length < 5) return { usual: 10_000, slow: 20_000 };
  return { usual: rests[rests.length >> 1], slow: rests[Math.floor(rests.length * 0.7)] };
}

/** Cuts a trip number where the picker stopped long enough to go to the door and unload, or paused for `gap`. */
function splitAtDoor(trip: Trip, list: number[], day: Day, gap: number, slow: number): Trip[] {
  if (trip.key[0] !== "t") return [trip];
  const { picks, floor, grain } = day;
  const mine = trip.at.map((k) => picks[list[k]]);
  // An order is not put down half way, so a stop inside one is no end of a trip.
  const until = new Map<string, number>();
  mine.forEach((p, i) => p.order && until.set(p.order, i));
  const out: Trip[] = [];
  let busy = -1;
  mine.forEach((p, i) => {
    const pause = i ? p.t - mine[i - 1].t : Infinity;
    let ends = pause > gap;
    if (!ends && floor && busy < i) {
      const { straight, door } = legs(floor, mine[i - 1], p);
      ends = pause > Math.max(walkMs(door) + slow, walkMs(straight) + slow * 1.5) + 15_000 + (grain === MINUTE ? MINUTE : 0);
    }
    if (ends) out.push({ key: trip.key, at: [] });
    out[out.length - 1].at.push(trip.at[i]);
    if (p.order) busy = Math.max(busy, until.get(p.order)!);
    if (busy === i) busy = -1;
  });
  return out;
}

/** Joins an order to the one before when there was no time to go to the door between them. */
function joinChained(all: { list: number[]; trips: Trip[] }[], day: Day, floor: Floor): void {
  const { picks, grain } = day;
  const inside = movesIn(all, picks);
  // When people already seem to run from pick to pick, the floor is too big or the times are not from the shelf.
  const runs = inside.filter(({ a, b }) => b.t - a.t + grain < walkMs(legs(floor, a, b).straight, TOP_SPEED)).length;
  if (runs > inside.length * 0.15) return;
  const { usual, slow } = handling(inside, floor);
  const between: { gap: number; door: number }[] = [];
  for (const { list, trips } of all) {
    trips.forEach((trip, i) => {
      const before = trips[i - 1];
      if (!before || before.key[0] !== "o" || trip.key[0] !== "o") return;
      const [a, b] = [picks[list[before.at[before.at.length - 1]]], picks[list[trip.at[0]]]];
      const { straight, door } = legs(floor, a, b);
      // Near the door both ways take as long, and among slow picks a detour doesn't show.
      if (door - straight >= 25 && walkMs(door - straight) > slow - usual) between.push({ gap: b.t - a.t + grain, door });
    });
  }
  // One order that starts early may be a quick picker. When most do, it is how the
  // place works, and then a stop must be long enough to unload as well.
  const early = between.filter(({ gap, door }) => gap < walkMs(door) + usual).length;
  const habit = early >= 5 && early > between.length / 2;
  for (const { list, trips } of all) {
    for (let i = 1; i < trips.length; ) {
      const [a, b] = [trips[i - 1], trips[i]];
      const [start, end, next, until] = [a.at[0], a.at[a.at.length - 1], b.at[0], b.at[b.at.length - 1]].map((k) => picks[list[k]]);
      const { door } = legs(floor, end, next);
      const need = habit ? walkMs(door) + usual + 10_000 : walkMs(door, TOP_SPEED);
      const fits = a.at.length + b.at.length <= FULL_CART.picks && until.t - start.t <= FULL_CART.ms;
      if (a.key[0] === "o" && b.key[0] === "o" && next.t - end.t + grain < need && fits) {
        a.at = [...a.at, ...b.at];
        trips.splice(i, 1);
        day.joined++;
      } else i++;
    }
  }
}
