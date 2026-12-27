import type { AuditInput, AuditResult, PickerResult, Progress, Stop, Tour, TourResult } from "./types";
import { batch, hasOrders, type BestRoute } from "./batching";
import { routeBest, routeRecorded, routeSShape } from "./routing/index";
import { slot } from "./slotting";

const DAY = 86_400_000;

/** Every number on the page comes from here. Same input, same output, apart from `ms`. */
export function audit(input: AuditInput, onProgress?: (p: Progress) => void): AuditResult {
  const began = performance.now();
  const { layout, picks, tours, params } = input;

  const stopsOfPicks = (stops: Record<string, Stop>): Stop[] =>
    picks.map((p) => {
      const s = stops[p.loc];
      if (!s) throw new Error(`Row ${p.row}: location "${p.loc}" has no place on the floor`);
      return s;
    });
  const stopOf = stopsOfPicks(input.stops);
  const stopsOf = (tour: Tour, from: Stop[]): Stop[] => tour.picks.map((p) => from[p]);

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

  // Routes.
  const metres = { walked: 0, sShape: 0, best: 0, batched: 0, slotted: 0, combined: 0 };
  const pickers = new Map<string, PickerResult>();
  let proven = 0;
  const onRoutes = progress("routes");
  onRoutes(0, tours.length);
  const results = tours.map((tour, t): TourResult => {
    const stops = stopsOf(tour, stopOf);
    const walked = routeRecorded(layout, stops).length;
    const sShape = routeSShape(layout, stops).length;
    const best = routeBest(layout, stops);
    metres.walked += walked;
    metres.sShape += sShape;
    metres.best += best.length;
    if (best.exact) proven++;
    let row = pickers.get(tour.picker);
    if (!row) pickers.set(tour.picker, (row = { picker: tour.picker, tours: 0, picks: 0, walked: 0, best: 0 }));
    row.tours++;
    row.picks += tour.picks.length;
    row.walked += walked;
    row.best += best.length;
    onRoutes(t + 1, tours.length);
    return { walked, sShape, best: best.length, bestOrder: best.order, exact: best.exact, method: best.method };
  });

  // Carts. Without order ids nothing can be regrouped, and `tours` stays empty.
  const canBatch = hasOrders(picks);
  const batchWith = (stage: Progress["stage"], from: Stop[], best: BestRoute[]) => {
    const report = progress(stage);
    report(0, 1);
    const r = batch(
      { layout, picks, tours, stopOf: from, best, cartOrders: params.cartOrders, batchWindowMin: params.batchWindowMin },
      report,
    );
    report(1, 1);
    return r;
  };
  const carts = canBatch
    ? batchWith("batching", stopOf, results.map((r) => ({ length: r.best, order: r.bestOrder, exact: r.exact })))
    : { tours: [], total: metres.best };
  // Never worse by construction. min() only removes the rounding of a different order of adding.
  metres.batched = Math.min(carts.total, metres.best);

  // Slots.
  const onSlots = progress("slotting");
  onSlots(0, params.maxSwaps);
  const slots = slot(
    { layout, stops: input.stops, picks, tours, best: results.map((r) => r.best), maxSwaps: params.maxSwaps },
    onSlots,
  );
  onSlots(params.maxSwaps, params.maxSwaps);
  metres.slotted = slots.curve[slots.curve.length - 1];

  // All together. Regrouping starts from the recorded tours after the swaps, so
  // it can't be worse than the swaps alone. It can be worse than carts alone,
  // because the swaps were chosen for the recorded tours and not for the carts.
  // Then the honest figure is what one lever already gives, and that is reported.
  let together = metres.slotted;
  if (canBatch) {
    const moved = stopsOfPicks(slots.stops);
    const best = tours.map((tour) => routeBest(layout, stopsOf(tour, moved)));
    together = batchWith("combined", moved, best).total;
  }
  metres.combined = Math.min(together, metres.batched, metres.slotted);

  const distinct = (values: Iterable<string>): number => {
    const set = new Set(values);
    set.delete("");
    return set.size;
  };
  let spanStart = Infinity;
  let spanEnd = -Infinity;
  const days = new Set<number>();
  for (const { t } of picks) {
    if (t < spanStart) spanStart = t;
    if (t > spanEnd) spanEnd = t;
    days.add(Math.floor(t / DAY));
  }

  return {
    counts: {
      picks: picks.length,
      tours: tours.length,
      pickers: distinct(picks.map((p) => p.picker)),
      orders: distinct(picks.map((p) => p.order)),
      skus: distinct(picks.map((p) => p.sku)),
      locations: distinct(picks.map((p) => p.loc)),
      days: days.size,
      spanStart: picks.length > 0 ? spanStart : 0,
      spanEnd: picks.length > 0 ? spanEnd : 0,
    },
    metres,
    exactShare: tours.length > 0 ? proven / tours.length : 1,
    tours: results,
    batching: {
      available: input.picks.some((p) => p.order !== ""),
      tours: carts.tours,
      alreadyBatched: tours.filter((t) => t.orders.length > 1).length * 2 > tours.length,
    },
    slotting: slots,
    pickers: [...pickers.values()],
    ms: performance.now() - began,
  };
}
