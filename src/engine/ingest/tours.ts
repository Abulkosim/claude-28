import { depotStop, distance } from "../layout";
import type { Layout, Pick, Stop, Tour, TourOptions, TripRule, TripSummary } from "../types";

const MINUTE = 60_000;
/** An order or cart that comes back after this long, with other work between, is a new trip. */
const BACK_AGAIN = 15 * MINUTE;
/** The same for a cart: nobody leaves one standing to walk whole trips with another. */
const CART_AGAIN = 5 * MINUTE;
/** A blank trip number goes with a pick this near in time. */
const BLANK_NEAR = 5 * MINUTE;
/** With nothing between, only a night's rest ends a trip. */
const OVERNIGHT = 8 * 60 * MINUTE;
/** The pauses that end a trip, when nobody says otherwise. */
const GAP = { pauses: 5, "trip-column-pauses": 20 };

/** Metres a second. Nobody goes to the door and back faster than this. */
export const TOP_SPEED = 2;
/** How fast people walk between two picks, a little on the quick side. */
const WALK = 1.3;
/** The least time to put an order down at the door and take the next, in ms. */
const UNLOAD = 10_000;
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
  notes: TripNotes;
}

/** What had to be put right to cut the trips. */
export interface TripNotes {
  /** Values of the trip column that one person picked in turns, so several of them are one walk. */
  inTurns: number;
  /** Trip numbers that one person passed on to the next. */
  relayed: number;
  /** Names with orders or trips that nobody could walk alone at the same time. */
  sharedNames: number;
  /** Rows without a trip number, or an order number when there are no trips: put with the rest of their trip, and left alone. */
  blank: { placed: number; left: number };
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
  const byTrip = rule === "trip-column" || rule === "trip-column-pauses";
  // Orders are only taken as they come when joining them made no difference.
  const { relayed = 0, shared = 0 } = day.found.get(rule === "orders" && !chosen ? "orders-chained" : rule) ?? {};
  const values = (t: Trip) => new Set(t.at.map((i) => day.tours[i])).size;
  const notes: TripNotes = {
    inTurns: byTrip && day.named ? cut.flat().reduce((n, t) => n + (t.key[0] === "t" && values(t) > 1 ? values(t) : 0), 0) : 0,
    relayed,
    // Two people on one cart have each other's work around the clock too.
    sharedNames: relayed ? 0 : shared,
    blank: byTrip === day.trip && rule !== "pauses" ? day.blank : { placed: 0, left: 0 },
  };
  const gapMin = rule === "pauses" || rule === "trip-column-pauses" ? gapOf(rule, opts) : null;
  return { tours, other, notes, summary: { ...shape(picks, tours, clock), rule, auto: !chosen, gapMin, choices: open.map((r) => ({ rule: r, trips: count(r) })) } };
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
  /** Times are whole hours, which say nothing about a walk. */
  hours: boolean;
  /** The trip and the order of each pick, with blank ones filled where the log shows what they belong to. */
  tours: string[];
  orders: string[];
  blank: { placed: number; left: number };
  /** For each rule: numbers passed from one person to the next, and names used by several people at once. Set by `cutAll`. */
  found: Map<TripRule, { relayed: number; shared: number }>;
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
  const tours = picks.map((p) => p.tour);
  const orders = picks.map((p) => p.order);
  const blank = { placed: 0, left: 0 };
  const [ids, link] = tours.some(Boolean) ? [tours, orders] : [orders, null];
  if (clock && ids.some(Boolean) && !ids.every(Boolean)) for (const [who, list] of lists) fillBlanks(list, ids, link, who !== "", picks, blank);
  return {
    picks,
    tours,
    orders,
    blank,
    hours: picks.every((p) => p.t % (60 * MINUTE) === 0),
    found: new Map(),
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

/** Blank ids in a row that are put with the pick next to them. More of them are a trip that has no number. */
const FEW_BLANKS = 3;

/**
 * A row without a trip number belongs to the trip its picker is on: the trip
 * of the other lines of its order, or the one before and after it, or else
 * the nearer of the two. Without a name nobody knows who comes before, so only the order counts.
 */
function fillBlanks(list: number[], ids: string[], link: string[] | null, named: boolean, picks: Pick[], blank: { placed: number; left: number }): void {
  const known = new Map<string, number[]>();
  if (link) for (const i of list) if (ids[i] && link[i]) {
    const k = known.get(link[i]);
    if (k) k.push(i);
    else known.set(link[i], [i]);
  }
  const found: [number, string][] = [];
  for (let k = 0; k < list.length; ) {
    if (ids[list[k]]) {
      k++;
      continue;
    }
    let end = k;
    while (end < list.length && !ids[list[end]]) end++;
    const [before, after] = [list[k - 1], list[end]];
    for (let j = k; j < end; j++) {
      const i = list[j];
      const away = (o: number | undefined) => (o === undefined ? Infinity : Math.abs(picks[o].t - picks[i].t));
      const same = (link?.[i] && known.get(link[i])) || [];
      let from: number | undefined;
      if (same.length) from = same.reduce((x, y) => (away(y) < away(x) ? y : x));
      else if (named && before !== undefined && after !== undefined && ids[before] === ids[after]) from = before;
      else if (named && end - k <= FEW_BLANKS) from = away(after) < away(before) ? after : before;
      if (from !== undefined && away(from) <= (same.length ? OVERNIGHT : BLANK_NEAR)) found.push([i, ids[from]]);
      else blank.left++;
    }
    k = end;
  }
  for (const [i, id] of found) ids[i] = id;
  blank.placed += found.length;
}

/** The picks of one person, and the trips over them. */
interface Hand {
  who: string;
  list: number[];
  trips: Trip[];
}

/** The trips of each picker, in the order of `day.lists`. The lists themselves are only read. */
function cutAll(day: Day, rule: TripRule, gapMin: number): Trip[][] {
  const { picks, lists, clock } = day;
  const byTrip = rule === "trip-column" || rule === "trip-column-pauses";
  let shared = 0;
  const gap = clock ? (rule === "pauses" ? gapMin : GAP.pauses) * MINUTE : OVERNIGHT;
  const keysOf = (list: number[]) => list.map((i) => (byTrip && day.tours[i] ? `t${day.tours[i]}` : rule !== "pauses" && day.orders[i] ? `o${day.orders[i]}` : ""));
  // Lines without a name are not one person's, so nothing they do follows from one to the next.
  const alone = (who: string) => day.named && who !== "" && clock;
  let all: Hand[] = [...lists].map(([who, list]) => ({ who, list, trips: cut(list, keysOf(list), picks, gap, alone(who)) }));

  // Where orders are clearly picked in turns, lines of the same minute are too. Elsewhere such a
  // tie is the end of one order and the start of the next, and the lines of an order go together.
  const turns = all.some((h) => h.who !== "") && all.reduce((n, h) => n + (h.who ? overlaps(h, picks) : 0), 0) > all.reduce((n, h) => n + (h.who ? h.trips.length : 0), 0) * 0.1;
  if (!turns) {
    all = all.map((hand) => {
      const { who, list } = hand;
      const keys = keysOf(list);
      const at = keepTogether(list, keys, picks);
      if (!at) return hand;
      const trips = cut(at.map((k) => list[k]), keys, picks, gap, alone(who));
      return { who, list, trips: inOrder(trips.map((t) => ({ ...t, at: t.at.map((k) => at[k]) }))) };
    });
  }

  // Trip numbers picked in turns are lists on one cart, and lists follow each other there as orders do.
  let turned = false;
  if (day.named && rule !== "orders") {
    const merged = all.map((h) => (h.who === "" ? h : { ...h, trips: mergeInterleaved(h.trips) }));
    // Two people under one name are in two places at once. One person who picks in turns is not.
    const same = merged.every((h, i) => h.trips.length === all[i].trips.length);
    const [apart, together] = same ? [0, 0] : [tooFast(all, day), tooFast(merged, day)];
    if (together > 0.15 && apart < together / 3) shared = merged.filter((h, i) => h.trips.length < all[i].trips.length).length;
    else {
      const trips = (hands: Hand[]) => hands.reduce((n, h) => n + h.trips.filter((t) => t.key[0] === "t").length, 0);
      turned = trips(merged) < trips(all) * 0.8;
      all = merged;
    }
  }
  if (rule === "trip-column-pauses") {
    const slow = day.floor ? handling(movesIn(all, picks), day.floor, day.grain).slow : 0;
    for (const x of all) x.trips = inOrder(x.trips.flatMap((t) => splitAtDoor(t, x.list, day, gapMin * MINUTE, slow)));
  }
  if (day.named && day.floor && !day.hours && rule !== "orders" && rule !== "pauses" && !shared) joinChained(all, day, day.floor, turned ? "ot" : "o", turns);
  const out = all.map(({ list, trips }) => trips.map((t) => ({ ...t, at: t.at.map((k) => list[k]) })));
  const relayed = byTrip && clock ? joinRelays(out, picks) : 0;
  day.found.set(rule, { relayed, shared });
  return out;
}

const inOrder = (trips: Trip[]): Trip[] => {
  for (const t of trips) t.at.sort((a, b) => a - b);
  return trips.sort((a, b) => a.at[0] - b.at[0]);
};

/** Trips that begin before the one before them ended, by the clock alone. */
function overlaps({ list, trips }: Hand, picks: Pick[]): number {
  let n = 0;
  let end = -Infinity;
  for (const t of trips) {
    if (t.key === "") continue;
    if (picks[list[t.at[0]]].t < end) n++;
    end = Math.max(end, picks[list[t.at[t.at.length - 1]]].t);
  }
  return n;
}

/** Share of the moves inside trips that nobody can make in the time. */
function tooFast(all: Hand[], { picks, floor, grain }: Day): number {
  if (!floor) return 0;
  const inside = movesIn(all, picks);
  return inside.filter(({ a, b }) => b.t - a.t + grain < walkMs(legs(floor, a, b).straight, TOP_SPEED)).length / Math.max(1, inside.length);
}

/**
 * A cart handed from one person to the next is one walk. Only when that is
 * what most shared numbers look like: a number that two people use for trips
 * of their own seldom starts again just as the other one stops.
 */
function joinRelays(all: Trip[][], picks: Pick[]): number {
  const parts = new Map<string, { trip: Trip; from: Trip[] }[]>();
  for (const trips of all) for (const trip of trips) if (trip.key[0] === "t") parts.set(trip.key, [...(parts.get(trip.key) ?? []), { trip, from: trips }]);
  const shared = [...parts.values()].filter((p) => new Set(p.map((x) => x.from)).size > 1);
  const start = (t: Trip) => picks[t.at[0]].t;
  const end = (t: Trip) => picks[t.at[t.at.length - 1]].t;
  const passed = shared.filter((p) => {
    p.sort((a, b) => start(a.trip) - start(b.trip));
    return p.every((x, i) => i === 0 || (start(x.trip) >= end(p[i - 1].trip) && start(x.trip) - end(p[i - 1].trip) <= CART_AGAIN));
  });
  if (passed.length < 3 || passed.length < shared.length * 0.7) return 0;
  for (const [first, ...rest] of passed) {
    for (const { trip, from } of rest) {
      first.trip.at.push(...trip.at);
      from.splice(from.indexOf(trip), 1);
    }
  }
  return passed.length;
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
 * the order that was going on, last the one that goes on. Sorts `keys`, and
 * gives where in the list each one was, or null when there is no such tie. This only helps to tell where a trip
 * ends: inside it, the picks keep the order of the file.
 */
function keepTogether(list: number[], keys: string[], picks: Pick[]): number[] | null {
  const at = list.map((_, k) => k);
  let ties = false;
  for (let i = 0; i < list.length; ) {
    let j = i + 1;
    while (j < list.length && picks[list[j]].t === picks[list[i]].t) j++;
    if (j - i > 1 && new Set(keys.slice(i, j)).size > 1) {
      ties = true;
      const rank = new Map<string, number>();
      for (let k = i; k < j; k++) if (!rank.has(keys[k])) rank.set(keys[k], rank.size + 1);
      const after = keys[j];
      if (after !== undefined && rank.has(after)) rank.set(after, Infinity);
      if (i > 0 && rank.has(keys[i - 1])) rank.set(keys[i - 1], 0);
      const block = keys.slice(i, j).map((key, k) => ({ key, k: i + k }));
      block.sort((a, b) => (a.key === b.key ? a.k - b.k : rank.get(a.key)! - rank.get(b.key)!));
      block.forEach((x, k) => {
        at[i + k] = x.k;
        keys[i + k] = x.key;
      });
    }
    i = j;
  }
  return ties ? at : null;
}

interface Trip {
  key: string;
  /** Places in the picker's day, ascending. */
  at: number[];
}

/** `alone`: the list is one person's, so other work between two picks of an order is a trip of its own. */
function cut(list: number[], keys: string[], picks: Pick[], gap: number, alone: boolean): Trip[] {
  const trips: Trip[] = [];
  const open = new Map<string, Trip>();
  for (let k = 0; k < list.length; k++) {
    const key = keys[k];
    let trip = open.get(key);
    if (trip) {
      const last = trip.at[trip.at.length - 1];
      const pause = picks[list[k]].t - picks[list[last]].t;
      const limit = key === "" ? gap : last < k - 1 && alone ? (key[0] === "t" ? CART_AGAIN : BACK_AGAIN) : OVERNIGHT;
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

/** Joins orders, or trip numbers, whose lines alternate: one person can't be on two walks at once. */
function mergeInterleaved(trips: Trip[]): Trip[] {
  const out: Trip[] = [];
  for (const b of trips) {
    const a = out[out.length - 1];
    // Trips are in order of their first pick, so b starts inside a when a goes on after it.
    if (a && a.key && a.key[0] === b.key[0] && a.at[a.at.length - 1] > b.at[0]) a.at = [...a.at, ...b.at].sort((x, y) => x - y);
    else out.push({ ...b });
  }
  return out;
}

/** Every step from one pick to the next inside a trip. */
const movesIn = (all: Hand[], picks: Pick[]): Move[] =>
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
function handling(moves: Move[], floor: Floor, grain: number): { usual: number; slow: number } {
  const all = moves
    .filter(({ a, b }) => b.t - a.t < BACK_AGAIN)
    .map(({ a, b }) => b.t - a.t - walkMs(legs(floor, a, b).straight))
    .sort((a, b) => a - b);
  if (all.length < 5) return { usual: 10_000, slow: 20_000 };
  if (grain === MINUTE) {
    // Whole minutes are right on average, and never one by one. Their own scatter
    // is known, so what is left of it is how much the picks differ.
    const most = all.slice(0, Math.ceil(all.length * 0.97));
    const mean = most.reduce((n, x) => n + x, 0) / most.length;
    const spread = most.reduce((n, x) => n + (x - mean) ** 2, 0) / most.length - MINUTE ** 2 / 6;
    return { usual: Math.max(0, mean), slow: Math.max(0, mean) + 0.52 * Math.sqrt(Math.max(0, spread)) };
  }
  const rests = all.map((x) => Math.max(0, x));
  return { usual: rests[rests.length >> 1], slow: rests[Math.floor(rests.length * 0.7)] };
}

/** Cuts a trip number where the picker stopped long enough to go to the door and unload, or paused for `gap`. */
function splitAtDoor(trip: Trip, list: number[], day: Day, gap: number, slow: number): Trip[] {
  if (trip.key[0] !== "t") return [trip];
  const { picks, floor } = day;
  const mine = trip.at.map((k) => picks[list[k]]);
  const several = new Set(trip.at.map((k) => day.tours[list[k]])).size > 1;
  // An order is not put down half way, so a stop inside one is no end of a trip.
  const until = new Map<string, number>();
  const load = trip.at.map((k) => day.orders[list[k]] || (several ? day.tours[list[k]] : ""));
  load.forEach((id, i) => id && until.set(id, i));
  const out: Trip[] = [];
  let busy = -1;
  mine.forEach((p, i) => {
    const pause = i ? p.t - mine[i - 1].t : Infinity;
    let ends = pause > gap;
    if (!ends && floor && busy < i) {
      const { straight, door } = legs(floor, mine[i - 1], p);
      ends = pause > Math.max(walkMs(door) + slow, walkMs(straight) + slow * 1.5) + 15_000;
    }
    if (ends) out.push({ key: trip.key, at: [] });
    out[out.length - 1].at.push(trip.at[i]);
    if (load[i]) busy = Math.max(busy, until.get(load[i])!);
    if (busy === i) busy = -1;
  });
  return out;
}

/** Joins an order to the one before when there was no time to go to the door between them. */
function joinChained(all: Hand[], day: Day, floor: Floor, kinds: string, turns: boolean): void {
  const { picks, grain } = day;
  const chain = (a: Trip, b: Trip) => a.key !== "" && a.key[0] === b.key[0] && kinds.includes(a.key[0]);
  if (!all.some(({ who, trips }) => who !== "" && trips.some((t, i) => i > 0 && chain(trips[i - 1], t)))) return;
  // When people already seem to run from pick to pick, the floor is too big or the times are not from the shelf.
  if (tooFast(all, day) > 0.15) return;
  const { usual, slow } = handling(movesIn(all, picks), floor, grain);
  const gapAt = (list: number[], a: Trip, b: Trip) => {
    const [end, next] = [picks[list[a.at[a.at.length - 1]]], picks[list[b.at[0]]]];
    return { gap: next.t - end.t, ...legs(floor, end, next) };
  };
  // How long the stop between two orders was, over the straight walk and a usual pick, and how long the door takes.
  const between: { rest: number; door: number }[] = [];
  for (const { who, list, trips } of all) {
    if (who === "") continue;
    trips.forEach((b, i) => {
      const a = trips[i - 1];
      if (!a || !chain(a, b)) return;
      const { gap, straight, door } = gapAt(list, a, b);
      between.push({ rest: gap - walkMs(straight) - usual, door: walkMs(door - straight) + UNLOAD });
    });
  }
  // One order that starts early may be a quick picker. When many do, it is how the
  // place works, and then a stop must be long enough to unload as well.
  // Among slow picks a way to the door doesn't show, so there it can't be told.
  const most = (telling: typeof between, spare: number, share: number) => {
    const early = telling.filter(({ rest, door }) => rest < door - spare).length;
    return early >= 5 && early > telling.length * share;
  };
  const habit =
    most(between.filter(({ door }) => door - UNLOAD > Math.max(walkMs(25), slow - usual)), UNLOAD + 1000, 0.5) ||
    most(between.filter(({ door }) => door > (slow - usual) * 1.5), UNLOAD / 2, 0.25);
  // Whole minutes can be off by a minute, so half of a usual stop is allowed for. Where orders are
  // picked in turns they are joined already, and nearly every stop that is left is one at the door.
  const spare = grain === MINUTE && !turns ? UNLOAD * 2 : UNLOAD;
  for (const { who, list, trips } of all) {
    if (who === "") continue;
    for (let i = 1; i < trips.length; ) {
      const [a, b] = [trips[i - 1], trips[i]];
      const { gap, door } = gapAt(list, a, b);
      const need = habit ? walkMs(door) + usual + spare : walkMs(door, TOP_SPEED) - grain;
      const time = picks[list[b.at[b.at.length - 1]]].t - picks[list[a.at[0]]].t;
      if (chain(a, b) && gap < need && a.at.length + b.at.length <= FULL_CART.picks && time <= FULL_CART.ms) {
        a.at = [...a.at, ...b.at].sort((x, y) => x - y);
        trips.splice(i, 1);
        day.joined++;
      } else i++;
    }
  }
}
