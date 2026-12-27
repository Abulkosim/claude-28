import { DEFAULT_PARAMS, type AuditInput, type AuditParams, type AuditResult, type PickerResult, type Progress, type SortRule, type Stop, type TourResult } from "./types";
import { batch, type BestRoute } from "./batching";
import { routeBest, routeRecorded, routeSShape } from "./routing/index";
import { sortedLength } from "./routing/sorted";
import { slot } from "./slotting";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Nobody picks for this long: the shift is over. */
const PAUSE = 4 * HOUR;
/** Savings below this are rounding. */
const EPS = 1e-6;

/**
 * Every number on the page comes from here. Same input, same output, apart from `ms`.
 *
 * `previous` is the result of an earlier audit of the same log on the same floor.
 * Give it when only `params` changed: trips are then not routed again, the swaps
 * are kept when `maxSwaps` is the same, and the carts when the cart settings are.
 * The answer is the same as without it, sooner.
 */
export function audit(input: AuditInput, onProgress?: (p: Progress) => void, previous?: AuditResult): AuditResult {
  const began = performance.now();
  const { layout, picks } = input;
  const params = checked(input.params);

  // A map, because a location can be called "constructor" and a plain object has one of those.
  const stops = new Map(Object.entries(input.stops).filter(([, s]) => Number.isInteger(s.aisle) && Number.isFinite(s.y)));
  const usable = picks.map((p) => Number.isFinite(p.t) && stops.has(p.loc));
  const counted = picks.filter((_, i) => usable[i]);
  const dropped = picks.length - counted.length;
  /** For each tour, the positions in tour.picks that are counted. Pick indices stay those of the input. */
  const positions = dropped > 0 ? input.tours.map((tour) => [...tour.picks.keys()].filter((k) => usable[tour.picks[k]])) : null;
  const tours = positions
    ? input.tours.map((tour, t) => {
        const kept = positions[t].map((k) => tour.picks[k]);
        return { ...tour, picks: kept, orders: [...new Set(kept.map((p) => picks[p].order).filter((o) => o !== ""))] };
      })
    : input.tours;

  // A dropped pick is on no tour, so what stands in for its stop is never read.
  const nowhere: Stop = { aisle: layout.depotAisle, y: layout.crossAisles[0] };
  const stopsOfPicks = (from: Map<string, Stop>): Stop[] => picks.map((p, i) => (usable[i] ? from.get(p.loc)! : nowhere));
  const stopOf = stopsOfPicks(stops);

  /** Report the start, the end, and about every 2% between. */
  const progress = (stage: Progress["stage"]) => {
    let last = -1;
    return (done: number, total: number): void => {
      const step = total > 0 ? Math.floor((done / total) * 50) : 50;
      if (step === last) return;
      last = step;
      onProgress?.({ stage, done, total });
    };
  };

  const same = previous && previous.tours.length === tours.length && previous.counts.picks === counted.length ? previous : undefined;

  // Routes.
  const metres: AuditResult["metres"] = { walked: 0, sShape: 0, sorted: 0, sortRule: "aisle-bay", best: 0, batched: 0, slotted: 0, combined: 0, combinedUses: "none" };
  const pickers = new Map<string, PickerResult>();
  let proven = 0;
  /** Metres of each trip by each fixed sort. Which one counts is known when all are walked. */
  const bySort: Record<SortRule, number[]> = { "aisle-bay": [], serpentine: [] };
  const onRoutes = progress("routes");
  onRoutes(0, tours.length);
  const routes = tours.map((tour, t): TourResult => {
    let result = same?.tours[t];
    if (!result) {
      const at = tour.picks.map((p) => stopOf[p]);
      const { length, order, exact, method } = routeBest(layout, at);
      const walked = routeRecorded(layout, at).length;
      const sShape = routeSShape(layout, at).length;
      result = {
        walked,
        sShape,
        sorted: 0,
        // The same metres added in another order can differ in the last digit, and waste must not come out as -0.
        best: Math.min(length, walked, sShape),
        bestOrder: positions ? order.map((k) => positions[t][k]) : order,
        exact,
        method,
      };
      bySort["aisle-bay"].push(sortedLength(layout, at, "aisle-bay"));
      bySort.serpentine.push(sortedLength(layout, at, "serpentine"));
    }
    metres.walked += result.walked;
    metres.sShape += result.sShape;
    metres.best += result.best;
    if (result.exact) proven++;
    let row = pickers.get(tour.picker);
    if (!row) pickers.set(tour.picker, (row = { picker: tour.picker, tours: 0, picks: 0, walked: 0, best: 0 }));
    row.tours++;
    row.picks += tour.picks.length;
    row.walked += result.walked;
    row.best += result.best;
    onRoutes(t + 1, tours.length);
    return result;
  });

  if (same) {
    metres.sorted = same.metres.sorted;
    metres.sortRule = same.metres.sortRule;
  } else {
    const total = (rule: SortRule): number => bySort[rule].reduce((s, l) => s + l, 0);
    if (total("serpentine") < total("aisle-bay") - EPS) metres.sortRule = "serpentine";
    metres.sorted = total(metres.sortRule);
    routes.forEach((r, t) => (r.sorted = bySort[metres.sortRule][t]));
  }

  // Carts. With no orders to regroup, or no clock to say which ones start together, `tours` stays empty.
  const withOrder = counted.reduce((n, p) => n + (p.order !== "" ? 1 : 0), 0);
  const reason = input.noClock ? "no-clock" : withOrder === 0 || withOrder * 2 < counted.length ? "no-orders" : undefined;
  const available = reason === undefined;
  const sameCarts =
    same && same.batching.available === available && same.params.cartOrders === params.cartOrders && same.params.batchWindowMin === params.batchWindowMin;
  /** A trip's route as batching wants it: positions in the picks that are counted. */
  const known = (t: number): BestRoute => {
    const { best: length, bestOrder, exact } = routes[t];
    if (!positions) return { length, order: bestOrder, exact };
    const back = new Map(positions[t].map((k, i) => [k, i]));
    return { length, order: bestOrder.map((k) => back.get(k)!), exact };
  };
  const batchWith = (stage: Progress["stage"], from: Stop[], best: BestRoute[]) => {
    const report = progress(stage);
    report(0, 1);
    const r = batch({ layout, picks, tours, stopOf: from, best, cartOrders: params.cartOrders, batchWindowMin: params.batchWindowMin }, report);
    report(1, 1);
    return r;
  };
  let carts = { tours: [] as AuditResult["batching"]["tours"], total: metres.best };
  if (sameCarts) carts = { tours: same.batching.tours, total: same.metres.batched };
  else if (available) carts = batchWith("batching", stopOf, tours.map((_, t) => known(t)));
  // Never worse by construction. min() only removes the rounding of a different order of adding.
  metres.batched = Math.min(carts.total, metres.best);

  // Slots.
  const sameSlots = same && same.params.maxSwaps === params.maxSwaps;
  let slots = same?.slotting;
  if (!sameSlots || !slots) {
    const onSlots = progress("slotting");
    onSlots(0, params.maxSwaps);
    slots = slot({ layout, stops, picks, tours, best: routes.map((r) => r.best), maxSwaps: params.maxSwaps }, onSlots);
    onSlots(params.maxSwaps, params.maxSwaps);
  }
  metres.slotted = slots.curve[slots.curve.length - 1];

  // All together. Regrouping starts from the recorded tours after the swaps, so
  // it can't be worse than the swaps alone. It can be worse than carts alone,
  // because the swaps were chosen for the recorded tours and not for the carts.
  // Then the honest figure is what carts alone already give, and combinedUses says so.
  if (sameCarts && sameSlots) {
    metres.combined = same.metres.combined;
    metres.combinedUses = same.metres.combinedUses;
  } else {
    let together = metres.slotted;
    if (available && slots.swaps.length > 0) {
      const moved = stopsOfPicks(new Map(Object.entries(slots.stops)));
      const best = tours.map((tour, t) =>
        tour.picks.some((p) => moved[p] !== stopOf[p]) ? routeBest(layout, tour.picks.map((p) => moved[p])) : known(t),
      );
      together = Math.min(together, batchWith("combined", moved, best).total);
    }
    metres.combined = Math.min(together, metres.batched);
    if (metres.combined < metres.best - EPS) {
      if (slots.swaps.length === 0 || metres.batched <= together) metres.combinedUses = "carts";
      else metres.combinedUses = together < metres.slotted - EPS ? "carts+slots" : "slots";
    }
  }

  const distinct = (values: string[]): number => new Set(values.filter((v) => v !== "")).size;
  const times = Float64Array.from(counted, (p) => p.t).sort();

  return {
    counts: {
      picks: counted.length,
      tours: tours.length,
      pickers: distinct(counted.map((p) => p.picker)),
      orders: distinct(counted.map((p) => p.order)),
      skus: distinct(counted.map((p) => p.sku)),
      locations: distinct(counted.map((p) => p.loc)),
      days: input.noClock ? Math.min(1, times.length) : workingDays(times),
      dropped,
      spanStart: times[0] ?? 0,
      spanEnd: times[times.length - 1] ?? 0,
    },
    metres,
    exactShare: tours.length > 0 ? proven / tours.length : 1,
    tours: routes,
    batching: {
      available,
      ...(reason && { reason }),
      tours: carts.tours,
      alreadyBatched: tours.filter((t) => t.orders.length > 1).length * 2 > tours.length,
    },
    slotting: slots,
    pickers: [...pickers.values()],
    params,
    ms: performance.now() - began,
  };
}

function checked(params: AuditParams): AuditParams {
  const or = (key: keyof AuditParams): number => Math.max(0, Number.isFinite(params[key]) ? params[key] : DEFAULT_PARAMS[key]);
  return { cartOrders: or("cartOrders"), batchWindowMin: or("batchWindowMin"), maxSwaps: Math.floor(or("maxSwaps")) };
}

/** See AuditResult.counts.days. `times` are in order. */
function workingDays(times: Float64Array): number {
  // A shift belongs to the date in its middle: then a night shift is one day, and a split day too.
  const dates = new Set<number>();
  let long = 0;
  for (let i = 0; i < times.length; ) {
    let end = i;
    while (end + 1 < times.length && times[end + 1] - times[end] < PAUSE) end++;
    const length = times[end] - times[i];
    if (length <= DAY) dates.add(Math.floor((times[i] + length / 2) / DAY));
    else long += Math.round(length / DAY);
    i = end + 1;
  }
  return dates.size + long;
}
