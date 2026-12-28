import type { AuditResult, Doubt, Issue, Layout, Table, TripRule, TripSummary } from "../src/engine/types";

export interface Full {
  file: string;
  reading: {
    format: Table["meta"];
    columns: Record<string, string | null>;
    location: { roles: string[]; fit: number; rowFit?: number; examples: { code: string; tokens: string[] }[] };
    timeFormat: string | null;
    issues: Issue[];
    doubts: Doubt[];
    unknownLocations: { code: string; count: number }[];
    trips: TripSummary;
  };
  floor: Layout & { aisleNames: string[]; bays: number; bayLength?: number; door?: string; paired?: boolean; oddEven?: boolean; crossEvery?: number | null };
  result: AuditResult;
}

export function km(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

export function hours(m: number, speed: number): string {
  const min = Math.round(m / speed / 60);
  const h = Math.floor(min / 60);
  return h > 0 ? `${h} h ${String(min % 60).padStart(2, "0")} min` : `${min} min`;
}

/** Three figures at most, since it stands after "about". The page rounds the same way. */
const money = (exact: number): string => (exact < 1 ? (Math.round(exact * 100) / 100).toFixed(2) : String(Math.round(Number(exact.toPrecision(3)))));

function pct(part: number, whole: number): string {
  return whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "0%";
}

const int = (n = 0) => n.toLocaleString("en");

const visits = (n: number) => `${int(n)} visit${n === 1 ? "" : "s"}`;

/** Each rule as the end of "A trip is ...". */
const RULES: Record<TripRule, (gap: number | null) => string> = {
  "trip-column": () => "each value of the trip column",
  "trip-column-pauses": (gap) => `each value of the trip column, and a new one after a stop long enough to go to the door, or a pause of ${gap} min`,
  orders: () => "each order",
  "orders-chained": () => "the orders a picker took on one cart: picked in turns, or with no time to go to the door between them",
  pauses: (gap) => `the picks of one person until a pause of ${gap} min`,
};

/** How the trips were cut, and what they look like. */
export function tripLines({ rule, auto, gapMin, trips, picksPerTrip, minutesPerTrip, ordersPerTrip, outside, choices }: TripSummary): string[] {
  const usual = [`${int(picksPerTrip)} pick${picksPerTrip === 1 ? "" : "s"}`];
  if (minutesPerTrip !== null) usual.push(`${minutesPerTrip} min`);
  if (ordersPerTrip > 0) usual.push(`${int(ordersPerTrip)} order${ordersPerTrip === 1 ? "" : "s"}`);
  const out = [`A trip is ${RULES[rule](gapMin)}${auto ? " (our guess)" : ""}.`, `${int(trips)} trips. The middle one has ${usual.join(", ")}.`];
  if (outside > 0) out.push(`${outside < 0.005 ? "Under 1" : Math.round(outside * 100)}% of the picks are in trips longer than two hours or 300 picks.`);
  const others = choices.filter((c) => c.rule !== rule);
  if (others.length) out.push(`Other ways to cut: ${others.map((c) => `--trips ${c.rule} (${int(c.trips)})`).join(", ")}.`);
  return out;
}

/** A doubt as a sentence or two. */
export function doubtLine({ kind, n, m, example, values = [], reason, level }: Doubt): string {
  switch (kind) {
    case "no-time":
      return "There is no time column, so the order of the picks is unknown.";
    case "no-trip-column":
      return "There is no picker, order or trip column, so trips were cut by pauses alone.";
    case "giant-trips":
      return n === 1 ? `All ${int(m)} picks fell into one trip.` : `Half of the ${int(n)} trips have ${int(m)} picks or more. That is a whole shift, not one walk.`;
    case "one-pick-trips":
      return `${int(n)} of ${int(m)} trips have one pick. Either the column used for trips is really a line number, or each trip is a single pick and there is no order to improve.`;
    case "no-walk-order":
      return `In ${int(n)} of ${int(m)} trips every line has the same time, so the log doesn't show the walking order.`;
    case "nothing-placed":
      return `None of the ${int(n)} rows could be placed on a floor.`;
    case "deep-floor":
      return `An aisle comes out ${int(n)} m long. Check the bay length. If it is right, the bay may be another part of the code.`;
    case "sparse-bays":
      return `Only ${int(n)} of ${int(m)} bay positions are ever used. The bay is probably another part of the code.`;
    case "sparse-floor":
      return `Only ${int(n)} of the ${int(m)} places on this floor are ever used. The codes may not name real aisles and bays.`;
    case "short-aisles":
      return `The floor comes out as ${int(n)} aisles that are only ${int(m)} bays deep. The aisle and the bay may be swapped.`;
    case "date-locations":
      return `${int(n)} of ${int(m)} locations look like dates, such as ${example}. Excel may have changed them.`;
    case "opaque-locations":
      return `Locations such as ${example} are plain running numbers. They don't show an aisle and a bay.`;
    case "many-left-out":
      return `${int(n)} of ${int(m)} rows were left out${example ? `, some with a location that doesn't fit, such as ${example}` : ""}.`;
    case "filled-down":
      return `Blank cells were filled from the row above, on ${int(n)} rows: ${example}.`;
    case "mixed-rows":
      return `The column ${example} has ${int(n)} different values. Every row was counted as a pick.`;
    case "other-sheets":
      return `Read: ${example}. Left out, though ${n === 1 ? "it looks like a log" : "they look like logs"} too: ${values.join(", ")}.`;
    case "sheets-joined":
      return `${int(n)} sheets with the same columns were read as one log: ${example}.`;
    case "not-first-sheet":
      return `This is the sheet ${example}, which is not the first one.`;
    case "orders-merged":
      return `${int(n)} trips carry several orders that were picked in turns. Each was counted as one walk.`;
    case "trip-column-ignored":
      return `The column ${example} was not used for trips: ${reason === "per-row" ? "its value changes on every row" : reason === "splits-orders" ? "its value changes inside most orders" : "several people have the same value at once"}.`;
    case "mixed-dates":
      return `Dates come in two styles: ${int(n)} rows with the day first, ${int(m)} with the month first.`;
    case "returns":
      return `${int(n)} rows have a negative quantity, such as ${example}. They are returns, so they were left out.`;
    case "two-readings":
      if (values[0] === "orders-chained") return `Orders seem to be picked one after another on one cart: ${int(n)} trips. If each order was its own trip, there are ${int(m)}.`;
      if (values[0] === "trip-column-pauses") return `The numbers in ${example ?? "the trip column"} seem to be used again: ${int(n)} trips with a new one after each long stop. Without that, there are ${int(m)}.`;
      return `Each value of ${example ?? "the trip column"} was counted as one trip: ${int(n)} trips. If a new one starts after each long stop, there are ${int(m)}.`;
    case "no-picker-column":
      return `There is no picker column, so each of the ${int(n)} orders was counted as a trip. If several orders share a cart, the real walk is much shorter.`;
    case "long-trips":
      return `Half of the ${int(n)} trips last ${m} hours or more. That is a whole shift, not one walk.`;
    case "too-far-for-the-clock":
      return `The log would need ${int(n)} km of walking in ${int(m)} hours. ${level === "stop" ? "Nobody walks that fast." : "That is faster than people walk while picking."} The bay length or the aisle spacing is probably too large.`;
    case "scanned-later":
      return `${int(n)} of ${int(m)} moves inside trips are faster than a person can walk. The times were not all recorded at the shelf, so the order of the scans is not always the order of the walk, and the waste may be overstated.`;
    case "stray-dates":
      return n === 1 ? `One row is dated far from the rest, ${example}. It was left out.` : `${int(n)} rows are dated far from the rest, such as ${example}. They were left out.`;
    case "negative-quantities":
      return `${int(n)} of ${int(m)} quantities are below zero, as in stock movements. They were counted as picks.`;
    case "rows-filtered":
      return `Only rows with ${values.map((v) => v || "a blank").join(", ")} in the column ${example} were counted. ${int(n)} of ${int(m)} rows were left out.`;
    case "several-floors":
      return `The codes start with ${int(n)} floors, buildings or zones: ${values.join(", ")}. Their aisles were laid side by side.`;
    case "zone-left-out":
      return `The same locations come up under several values of the column ${example}. If they are different shelves, that column belongs to the location.`;
    case "no-header":
      return "The file has no column names, so the columns were guessed from what is in them.";
    case "trips-merged":
      return `${int(n)} values of ${example ?? "the trip column"} are picked in turns by one person, so they were counted as ${int(m)} walk${m === 1 ? "" : "s"}.`;
    case "trips-handed-over":
      return `${int(n)} numbers in ${example ?? "the trip column"} go from one person to the next without a stop. Each was counted as one walk.`;
    case "blank-trips": {
      const placed = n ? `${int(n)} rows have nothing in ${example}. They were put with the trip their picker was on.` : "";
      if (!m) return placed;
      return n ? `${placed} ${int(m)} more had no trip near them and were counted apart.` : `${int(m)} rows have nothing in ${example} and no trip near them. They were counted apart.`;
    }
    case "shared-names":
      return `${int(n)} of ${int(m)} names have work in two places at once, so several people seem to share them. Each order or trip number was counted on its own.`;
    case "unused-cart":
      return `The column ${example} looks like a cart or trip number but was not used. If it is one, choose it as the trip column.`;
    case "minute-times":
      return "Times are to the minute. Inside a minute the order of the file was taken as the order of the walk, so the waste is less certain.";
    case "even-scans":
      return "The time between two scans doesn't grow with the way between them. The picks were probably confirmed later, away from the shelf, so the order of the scans may not be the order of the walk.";
    case "no-dates":
      return `The times have no date and the clock goes back. The log was read as ${int(n)} days.`;
    case "repeated-rows":
      return `${int(n)} of ${int(m)} rows are in the file twice. Each was counted once.`;
    case "bad-quantities":
      return `${int(n)} quantities can't be read, such as ${example}. Each was counted as 1.`;
    case "aisle-steps":
      return `Aisles are named ${values.join(", ")} and so on, with nothing between. They were laid side by side.`;
    case "aisle-sides":
      return `Names such as ${values.join(" and ")} were read as the two sides of one aisle. That gives ${int(n)} aisles.`;
    case "high-waste":
      return `${n}% of the walk comes out as wasted. That is unusually high. Check the reading.`;
  }
}

const LEFT_OUT: Partial<Record<Issue["kind"], string>> = {
  "bad-time": "with a time that can't be read",
  "bad-location": "with a location that doesn't fit",
  "empty-location": "without a location",
};

/** Why rows are not picks. Each row is counted once, so the parts add up to the total. */
export function skippedLine(total: number, picks: number, issues: Issue[], doubts: Doubt[]): string | null {
  const skipped = total - picks;
  if (skipped <= 0) return null;
  const parts: string[] = [];
  let rest = skipped;
  const add = (n: number, why: string) => {
    if (n > 0) parts.push(`${int(n)} ${why}`);
    rest -= n;
  };
  for (const i of issues) if (LEFT_OUT[i.kind]) add(i.count, LEFT_OUT[i.kind]!);
  const told = (kind: Doubt["kind"]) => doubts.find((d) => d.kind === kind)?.n ?? 0;
  add(told("rows-filtered"), "that are not picks");
  add(told("returns"), "returned");
  add(told("stray-dates"), "dated far from the rest");
  add(told("repeated-rows"), "in the file twice");
  add(rest, "cut short");
  return `Skipped ${int(skipped)} of ${int(total)} rows: ${parts.join(", ")}.`;
}

/** The verdict as plain text. The point first. */
export function report(full: Full, opts: { speed: number; cost: number | null }): string {
  const r = full.result;
  const m = r.metres;
  const waste = m.walked - m.best;
  const c = r.counts;
  const out: string[] = [];
  const day = new Date(c.spanStart).toISOString().slice(0, 10);
  const lastDay = new Date(c.spanEnd).toISOString().slice(0, 10);

  // A log with only a clock starts on day zero, which is not a date to print.
  const dated = full.reading.timeFormat !== "time only, no date";
  out.push(dated ? `${full.file}, ${day}${lastDay !== day ? ` to ${lastDay}` : ""}` : full.file);
  out.push("");
  if (full.reading.doubts.length > 0) {
    out.push("Check first");
    for (const d of full.reading.doubts) out.push(`  ${doubtLine(d)}`);
    out.push("");
  }
  out.push(`This log walked ${km(m.walked)}.`);
  if (waste / Math.max(m.walked, 1) < 0.03) {
    out.push(`It was already walked close to the shortest way: ${pct(waste, m.best)} over.`);
  } else {
    out.push(`${km(waste)} of it was for nothing (${pct(waste, m.walked)}).`);
    // From the distance as printed, so that a reader who checks the sum gets the same.
    const shown = m.walked < 2000 ? Math.round(waste) : Math.round(waste / 100) * 100;
    let line = `That is ${hours(shown, opts.speed)} of walking at ${opts.speed} m/s`;
    if (opts.cost !== null) line += `, about ${money((shown / opts.speed / 3600) * opts.cost)} at ${opts.cost} an hour`;
    out.push(line + ".");
  }
  out.push("");
  out.push(
    `${c.picks.toLocaleString("en")} picks, ${c.tours.toLocaleString("en")} trips, ${c.pickers} pickers, ` +
      `${c.days} day${c.days === 1 ? "" : "s"}. Floor: ${full.floor.aisles} aisles, ${full.floor.bays} bays, ` +
      `${full.floor.crossAisles.length - 1} block${full.floor.crossAisles.length === 2 ? "" : "s"}.`,
  );
  if (full.floor.bayLength !== undefined) {
    const { paired, oddEven, crossEvery } = full.floor;
    out.push(`Counted with ${full.floor.bayLength} m bays, ${full.floor.aislePitch} m between aisles, the door at ${full.floor.door ?? "the left end"},`);
    out.push(
      `  ${paired ? "two rack names to one walking aisle" : "every rack name its own walking aisle"} (--paired), ` +
        `${oddEven ? "odd bays facing even bays" : "all bays in one line"} (--odd-even), ` +
        `${crossEvery ? `a middle cross aisle after every ${crossEvery} bays` : "no middle cross aisle"} (--cross-every).`,
    );
    out.push("  Another floor gives other metres, often by a third. Set these, --bay, --pitch and --door to yours.");
  }
  out.push("");
  out.push("Trips");
  for (const line of tripLines(full.reading.trips)) out.push(`  ${line}`);
  out.push("");
  out.push("Ways to get it back");
  // Each row is what that way adds.
  const row = (name: string, saved: number, note: string) => `  ${name.padEnd(37)}${(saved > 0 ? `-${km(saved)}` : "0 m").padStart(10)}   ${note}`.trimEnd();
  const sorted = m.walked - m.sorted;
  const sortNote = m.sortRule === "serpentine" ? "one fixed sort: up one aisle, down the next" : "one fixed sort: aisle by aisle, front to back";
  out.push(row("Sort the pick list by aisle and bay", sorted, sorted > 0 ? sortNote : "a fixed sort would not help here"));
  out.push(row("The shortest order for every trip", waste, "a route for each trip, includes the sort"));
  if (r.batching.available) {
    out.push(row("Put orders on one cart", m.best - m.batched, "on top of the shortest order"));
  } else if (r.batching.reason) {
    out.push(`  ${"Put orders on one cart".padEnd(37)}${"?".padStart(10)}   ${r.batching.reason === "no-clock" ? "the log has no time of day, so carts can't be planned" : "most rows have no order number, so carts can't be planned"}`);
  }
  if (r.slotting.swaps.length > 0) {
    out.push(row("Move fast items closer", m.best - m.slotted, `${r.slotting.swaps.length} swaps, on top of the shortest order${r.slotting.exact ? "" : ", estimated"}${r.slotting.cut ? ", there may be more" : ""}`));
  }
  out.push(row("All together", m.walked - m.combined, ""));
  if (r.slotting.swaps.length > 0) {
    out.push("");
    out.push("First swaps");
    for (const s of r.slotting.swaps.slice(0, 5)) {
      out.push(`  ${s.a} (${visits(s.aVisits)}) with ${s.b} (${visits(s.bVisits)}), saves ${r.slotting.exact ? "" : "about "}${km(s.gain)}`);
    }
  }
  out.push("");
  out.push("How this was counted");
  out.push("  Walked: door, the picks in the order they were scanned, door, by the shortest way.");
  // Nothing in the log can confirm this, so it has to be said.
  const { rule } = full.reading.trips;
  if (rule === "orders" || rule === "orders-chained") out.push(`  ${full.reading.columns.tour ? "Each" : "No trip column: each"} order is taken to start and end at the door. If pickers put more orders on a cart than we could see, the walk above is too long.`);
  else if (rule === "pauses") out.push("  No trip or order number: a trip is taken to start and end at the door, with a pause between two trips.");
  else out.push("  If the trips and the floor above are right, and each pick was scanned at the shelf, the real walk was at least this long.");
  out.push(
    r.exactShare === 1
      ? "  Best order: proven shortest for every trip."
      : `  Best order: proven shortest for ${(Math.min(0.999, r.exactShare) * 100).toFixed(1)}% of trips, best found for the rest.`,
  );
  out.push("  Not counted: lifts and ladders, waiting, searching, one-way aisles, bin sizes.");

  const skipped = skippedLine(full.reading.format.totalRows, c.picks, full.reading.issues, full.reading.doubts);
  if (skipped) out.push("", skipped);
  out.push("");
  out.push(
    `Read as: ${Object.entries(full.reading.columns)
      .filter(([, v]) => v !== null)
      .map(([k, v]) => `${k}=${v}`)
      .join(", ")}; location ${full.reading.location.examples[0]?.code ?? "?"} = ${full.reading.location.roles.join(", ")}` +
      (full.reading.timeFormat ? `; dates ${full.reading.timeFormat}` : "") +
      ".",
  );
  return out.join("\n");
}
