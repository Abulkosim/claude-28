import type { AuditResult, Doubt, Issue, Layout, Table } from "../src/engine/types";

export interface Full {
  file: string;
  reading: {
    format: Table["meta"];
    columns: Record<string, string | null>;
    location: { roles: string[]; fit: number; examples: { code: string; tokens: string[] }[] };
    timeFormat: string | null;
    issues: Issue[];
    doubts: Doubt[];
    unknownLocations: { code: string; count: number }[];
  };
  floor: Layout & { aisleNames: string[]; bays: number; bayLength?: number; door?: string };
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

function pct(part: number, whole: number): string {
  return whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "0%";
}

const int = (n = 0) => n.toLocaleString("en");

const visits = (n: number) => `${int(n)} visit${n === 1 ? "" : "s"}`;

/** A doubt as a sentence or two. */
export function doubtLine({ kind, n, m, example }: Doubt): string {
  switch (kind) {
    case "no-time":
      return "There is no time column, so the order of the picks is unknown.";
    case "no-trip-column":
      return "There is no picker, order or trip column, so trips were cut by pauses alone.";
    case "giant-trips":
      return n === 1 ? `All ${int(m)} picks fell into one trip.` : `Half of the ${int(n)} trips have ${int(m)} picks or more. That is a whole shift, not one walk.`;
    case "one-pick-trips":
      return `${int(n)} of ${int(m)} trips have one pick. The order or trip column is probably not what it seems.`;
    case "no-walk-order":
      return `In ${int(n)} of ${int(m)} trips every line has the same time, so the log doesn't show the walking order.`;
    case "nothing-placed":
      return `None of the ${int(n)} rows could be placed on a floor.`;
    case "deep-floor":
      return `An aisle comes out ${int(n)} m long. The bay is probably another part of the code.`;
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
      return n === 1 ? `Another sheet in the workbook looks like a log too. This is ${example}.` : `${int(n)} other sheets in the workbook look like logs too. This is ${example}.`;
    case "sheets-joined":
      return `${int(n)} sheets with the same columns were read as one log: ${example}.`;
    case "not-first-sheet":
      return `This is the sheet ${example}, which is not the first one.`;
    case "orders-merged":
      return `${int(n)} trips carry several orders that were picked in turns. Each was counted as one walk.`;
    case "trip-column-ignored":
      return `The column ${example} was not used for trips: it changes on every row, or several people share its values.`;
    case "mixed-dates":
      return `Dates come in two styles: ${int(n)} rows with the day first, ${int(m)} with the month first.`;
    case "returns":
      return `${int(n)} rows have a negative quantity, such as ${example}. They are returns, so they were left out.`;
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
  add(doubts.find((d) => d.kind === "returns")?.n ?? 0, "returned");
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
    let line = `That is ${hours(waste, opts.speed)} of walking at ${opts.speed} m/s`;
    if (opts.cost !== null) line += `, about ${((waste / opts.speed / 3600) * opts.cost).toFixed(0)} at ${opts.cost} an hour`;
    out.push(line + ".");
  }
  out.push("");
  out.push(
    `${c.picks.toLocaleString("en")} picks, ${c.tours.toLocaleString("en")} trips, ${c.pickers} pickers, ` +
      `${c.days} day${c.days === 1 ? "" : "s"}. Floor: ${full.floor.aisles} aisles, ${full.floor.bays} bays, ` +
      `${full.floor.crossAisles.length - 1} block${full.floor.crossAisles.length === 2 ? "" : "s"}.`,
  );
  if (full.floor.bayLength !== undefined) {
    out.push(
      `Counted with ${full.floor.bayLength} m bays, ${full.floor.aislePitch} m between aisles, the door at ${full.floor.door ?? "the left end"}. ` +
        "Other sizes give other metres: set --bay, --pitch and --door to your floor.",
    );
  }
  out.push("");
  out.push("Ways to get it back");
  const row = (name: string, saved: number, note: string) => `  ${name.padEnd(34)}${`-${km(saved)}`.padStart(10)}   ${note}`.trimEnd();
  const sorted = m.walked - m.sShape;
  out.push(sorted > 0 ? row("Sort the pick list by aisle", sorted, "a sort rule, no moves") : `  ${"Sort the pick list by aisle".padEnd(34)}${"0 m".padStart(10)}   a simple sort would not help here`);
  out.push(row("The shortest order for every trip", waste, "needs a route for each trip"));
  if (r.batching.available) {
    out.push(row("Put orders on one cart", m.walked - m.batched, "includes the shortest order"));
  } else if (r.batching.reason) {
    out.push(`  ${"Put orders on one cart".padEnd(34)}${"?".padStart(10)}   ${r.batching.reason === "no-clock" ? "the log has no time of day, so carts can't be planned" : "most rows have no order number, so carts can't be planned"}`);
  }
  if (r.slotting.swaps.length > 0) {
    out.push(row(`Move fast items closer`, m.walked - m.slotted, `${r.slotting.swaps.length} swaps, includes the shortest order${r.slotting.exact ? "" : ", estimated"}`));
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
  out.push("  With the floor sizes above, the real walk was at least this long.");
  // Nothing in the log can confirm this, so it has to be said.
  const { tour, order } = full.reading.columns;
  if (!tour) out.push(order ? "  No trip column: each order is taken to start and end at the door." : "  No trip or order column: a new trip starts after a pause, and starts and ends at the door.");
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
