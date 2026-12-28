/**
 * Qadam engine contract.
 *
 * Everything in src/engine is pure TypeScript: no DOM, no Node APIs, no
 * dependencies except fflate (xlsx unzip). The same code runs in a browser
 * worker, in the CLI and in tests.
 *
 * Units: metres. Times: milliseconds since the Unix epoch. A timestamp in a
 * file has no zone, so the wall-clock time is read as if it were UTC and is
 * shown back the same way (use getUTC* when formatting).
 *
 * This file is the contract between modules. Change it only by agreement
 * with the harness; add to your own module's files instead.
 */

// ───────────────────────────── geometry ─────────────────────────────

/** A point on the floor, in metres. x runs across the aisles, y along them. */
export interface Pt {
  x: number;
  y: number;
}

/**
 * A parallel-aisle warehouse.
 *
 * Walking aisles are vertical lines at x = aisle * aislePitch, for
 * aisle = 0 .. aisles-1. Cross aisles are horizontal lines at the y values
 * in `crossAisles` (ascending). crossAisles[0] is the front, the last one is
 * the back. Two cross aisles means one block; three means two blocks, etc.
 * A picker can change aisle only on a cross aisle.
 *
 * The depot (where a tour starts and ends) sits where aisle `depotAisle`
 * meets the front cross aisle.
 *
 * aisleWidth and crossAisleWidth are for drawing only. Distances treat
 * aisles and cross aisles as lines.
 */
export interface Layout {
  aisles: number;
  aislePitch: number;
  crossAisles: number[];
  depotAisle: number;
  aisleWidth: number;
  crossAisleWidth: number;
}

/** A place a picker stands to pick: which walking aisle, how far along it. */
export interface Stop {
  aisle: number;
  y: number;
}

// ───────────────────────────── the log ─────────────────────────────

/** One pick line from the file, cleaned. */
export interface Pick {
  /** 1-based row number in the source file, for error messages. */
  row: number;
  /** When it was picked. See the note on times above. */
  t: number;
  picker: string;
  order: string;
  /** Tour, batch or cart id from the file. "" when the file has none. */
  tour: string;
  /** Location code exactly as written in the file, trimmed. */
  loc: string;
  sku: string;
  qty: number;
}

/** One trip: depot, some picks, depot. */
export interface Tour {
  id: string;
  picker: string;
  /** Time of the first and last pick. */
  start: number;
  end: number;
  /** Indices into the picks array, in the order they were recorded. */
  picks: number[];
  /** Distinct order ids on this tour. */
  orders: string[];
}

// ───────────────────────────── routing ─────────────────────────────

export type RouteMethod =
  | "recorded" // the order in the log
  | "s-shape" // walk every aisle that has a pick, end to end, serpentine
  | "ratliff-rosenthal" // exact, single block
  | "held-karp" // exact, few stops
  | "local-search"; // best found, not proven

export interface Route {
  /** A permutation of 0..stops.length-1: the visiting order. */
  order: number[];
  /** Depot, the stops in that order, depot. Metres. */
  length: number;
  /** True when no shorter route exists (proven by the method). */
  exact: boolean;
  method: RouteMethod;
}

// ───────────────────────────── the audit ─────────────────────────────

export interface AuditParams {
  /** Batching lever: most orders one cart can take. */
  cartOrders: number;
  /** Batching lever: orders can share a cart only if they all start within this many minutes of the first of them. */
  batchWindowMin: number;
  /** Slotting lever: how many swaps to propose at most. */
  maxSwaps: number;
}

export const DEFAULT_PARAMS: AuditParams = {
  cartOrders: 4,
  batchWindowMin: 30,
  maxSwaps: 40,
};

export interface AuditInput {
  layout: Layout;
  /** Location code to stop. A pick whose loc is missing here is left out, see counts.dropped. */
  stops: Record<string, Stop>;
  picks: Pick[];
  tours: Tour[];
  /** A setting that is not a finite number falls back to its default. */
  params: AuditParams;
  /** True when `t` only keeps the order of the rows, because the file has no time of day. */
  noClock?: boolean;
}

/**
 * A fixed order for every pick list. "aisle-bay": aisle by aisle, front to back.
 * "serpentine": aisle by aisle from the door's side, up one and down the next.
 */
export type SortRule = "aisle-bay" | "serpentine";

export interface TourResult {
  /** Metres, visiting the picks in the recorded order. The real walk was at least this. */
  walked: number;
  /** Metres with the plain S-shape rule. */
  sShape: number;
  /** Metres with the picks sorted by metres.sortRule. Can be more than `walked`. */
  sorted: number;
  /** Metres with the best order found. */
  best: number;
  /** Visiting order for `best`: a permutation of positions in tour.picks, without those of dropped picks. */
  bestOrder: number[];
  /** True when `best` is proven shortest. */
  exact: boolean;
  method: RouteMethod;
}

/** A tour after re-batching: several orders on one cart. */
export interface BatchTour {
  picker: string;
  start: number;
  orders: string[];
  /** Indices into picks, already in best visiting order. */
  picks: number[];
  length: number;
  exact: boolean;
}

/** Swap everything stored at location a with everything stored at location b. */
export interface Swap {
  a: string;
  b: string;
  /** How many times each was visited in the log. */
  aVisits: number;
  bVisits: number;
  /** Metres saved over the whole log by this swap, measured after the swaps before it. */
  gain: number;
}

export interface PickerResult {
  picker: string;
  tours: number;
  picks: number;
  walked: number;
  best: number;
}

export interface AuditResult {
  counts: {
    picks: number;
    tours: number;
    pickers: number;
    orders: number;
    skus: number;
    locations: number;
    /**
     * Working days. The log is cut where nobody picks for 4 hours or more. A stretch
     * of up to 24 hours belongs to the date of its middle, and stretches with the same
     * date are one day. A longer one counts its length in days, rounded. A night shift
     * is 1, a split day is 1, four days around the clock are 4. 1 with noClock.
     */
    days: number;
    /** Picks left out: the time is not a number, or the location has no place on the floor. */
    dropped: number;
    spanStart: number;
    spanEnd: number;
  };
  /** Totals over the whole log, metres. */
  metres: {
    /** As recorded. */
    walked: number;
    /** Same tours, S-shape walk. It adapts to the aisles of each trip, so no fixed sort of the pick list gives it: see `sorted`. */
    sShape: number;
    /**
     * Same tours, every pick list sorted by one fixed key: the better of the two in
     * SortRule over the whole log. More than `walked` when sorting would not help.
     */
    sorted: number;
    sortRule: SortRule;
    /** Same tours, best order. walked - best is the headline waste. */
    best: number;
    /** Orders re-batched onto carts, best order. */
    batched: number;
    /** Same tours, best order, after the proposed swaps. */
    slotted: number;
    /** Swaps, then re-batched, best order. When one lever alone gives less walking, that one. */
    combined: number;
    /** What `combined` is made of. "carts": the swaps add nothing to the carts and are not in it. */
    combinedUses: "carts+slots" | "carts" | "slots" | "none";
  };
  /** Share of tours (0..1) whose best route is proven shortest. */
  exactShare: number;
  /** One per input tour, same order. */
  tours: TourResult[];
  batching: {
    /** False when carts can't be planned from this log. `reason` says why. */
    available: boolean;
    /** "no-clock": see AuditInput.noClock. "no-orders": fewer than half of the picks have an order id. */
    reason?: "no-orders" | "no-clock";
    tours: BatchTour[];
    /** True when the log already carries more than one order on most tours. */
    alreadyBatched: boolean;
  };
  slotting: {
    swaps: Swap[];
    /** curve[k] is the total after the first k swaps: metres.best less the gains so far. */
    curve: number[];
    /** Location to stop after all swaps. */
    stops: Record<string, Stop>;
    /** False when a trip touched by a swap could not be proven, so the gains are estimates. Only with 5 blocks or more. */
    exact: boolean;
    /** True when the search ran out of its work budget with fewer than maxSwaps found: there may be more worthwhile swaps than these. */
    cut: boolean;
  };
  pickers: PickerResult[];
  /** The settings these numbers were counted with, after replacing any that were not numbers. */
  params: AuditParams;
  /** How long the audit took, milliseconds. */
  ms: number;
}

export interface Progress {
  stage: "routes" | "batching" | "slotting" | "combined";
  done: number;
  total: number;
}

// ───────────────────────────── reading a file ─────────────────────────────

export interface SheetInfo {
  name: string;
  /** Its rows are in this table. */
  read: boolean;
  /** Hidden in Excel. */
  hidden: boolean;
  /** Rows with data, the header not counted. */
  rows: number;
  /** It has a location column and a time or a date, so it could be a pick log. */
  log: boolean;
}

export interface Table {
  headers: string[];
  rows: string[][];
  meta: {
    format: "csv" | "tsv" | "xlsx";
    /** For text files. */
    delimiter?: string;
    encoding?: string;
    /** For xlsx: the sheet that was read (the first one, when several were read). */
    sheet?: string;
    /** For xlsx: every sheet in the workbook, in order. */
    sheets?: SheetInfo[];
    /** 0-based index of the header line in the file. -1 when there is none: the columns are then called "Column 1" and so on. */
    headerRow: number;
    totalRows: number;
  };
}

export type Role = "time" | "date" | "picker" | "order" | "tour" | "loc" | "sku" | "qty";

/**
 * Column index for each role, or null when the file has no such column.
 *
 * Some systems export the location as separate columns (aisle, bay, level).
 * Then `locParts` lists those columns in order and `loc` is null. The pick's
 * `loc` is the parts joined with "-", and the location pattern is read from
 * the joined text like any other code.
 */
export type ColumnMapping = Record<Role, number | null> & {
  locParts?: number[];
  /** Which rows are picks, for a log that also has put-aways or cancelled lines. Missing or null: all of them. */
  rows?: RowFilter | null;
};

export interface RowFilter {
  /** The column that says what kind of row it is. */
  col: number;
  /** The values of the rows to count, trimmed, as written. "" is a blank cell. */
  keep: string[];
}

/** A column that says what kind of row each one is, for the person to choose from. */
export interface RowKinds {
  col: number;
  header: string;
  /** Most common first. `pick`: the word names a pick. */
  values: { value: string; count: number; pick: boolean }[];
}

export interface ColumnGuess {
  mapping: ColumnMapping;
  /** 0..1 for each role that was mapped. */
  confidence: Partial<Record<Role, number>>;
}

export type TokenRole = "zone" | "aisle" | "bay" | "level" | "slot" | "ignore";

/** How a location code such as "A-12-3" is read. */
export interface LocationPattern {
  /**
   * How a code is cut into tokens.
   * "sep": split on anything that is not a letter or digit.
   * "class": as "sep", and also split where letters meet digits ("A12" gives "A", "12").
   * "fixed": cut by character widths, after removing separators.
   */
  split: { mode: "sep" | "class" | "fixed"; widths?: number[] };
  /** What each token means, by position. Exactly one "bay"; at least one "aisle". */
  roles: TokenRole[];
  /** Share of codes this pattern fits, 0..1. */
  fit: number;
  /** Share of rows with a location that this pattern fits, 0..1. One bad code can be on many rows. */
  rowFit?: number;
  /** A few codes and how they were cut, to show the person. */
  examples: { code: string; tokens: string[] }[];
}

/** The physical numbers a log can't tell us. All have sensible defaults. */
export interface FloorParams {
  /** Metres along the aisle that one bay number takes. */
  bayLength: number;
  /** Metres between the centre lines of neighbouring walking aisles. */
  aislePitch: number;
  /** Drawing only. */
  aisleWidth: number;
  crossAisleWidth: number;
  /** True when bay 1 faces bay 2, 3 faces 4: odd numbers one side, even the other. */
  oddEvenFacing: boolean;
  /** True when two aisle names share one walking aisle (rack A on the left, rack B on the right). */
  pairedRacks: boolean;
  /** Put a middle cross aisle after every N bay positions. null: front and back only. */
  crossEvery: number | null;
  /** Which walking aisle the depot sits at: a 0-based index, or a named spot. */
  depot: number | "left" | "middle" | "right";
}

export const DEFAULT_FLOOR: FloorParams = {
  bayLength: 1.2,
  aislePitch: 3.4,
  aisleWidth: 1.6,
  crossAisleWidth: 2.4,
  oddEvenFacing: false,
  pairedRacks: false,
  crossEvery: null,
  depot: "left",
};

export interface FloorBuild {
  layout: Layout;
  stops: Record<string, Stop>;
  /** Label for each walking aisle, by index. */
  aisleNames: string[];
  /** Bay positions along one aisle (the longest). */
  bays: number;
  /** Codes that did not fit the pattern, most frequent first. */
  unknown: { code: string; count: number }[];
}

export interface Issue {
  kind:
    | "bad-time"
    | "bad-location"
    | "empty-location"
    | "bad-quantity"
    | "duplicate-header"
    | "short-row";
  /** 1-based row in the file of the first example. */
  row: number;
  count: number;
  example: string;
}

export interface PicksBuild {
  picks: Pick[];
  issues: Issue[];
  /** How timestamps were read, for the person to check: e.g. "day.month.year". */
  timeFormat: string | null;
  /** False when the file gives no time of day: `t` then only keeps the order of the rows. */
  clock?: boolean;
  /** Rows left out on purpose. They are not in `issues`. */
  left?: {
    /** Rows that `mapping.rows` leaves out. */
    filtered: number;
    returns: { count: number; example: string };
    /** On days that stand apart from the rest and hold next to nothing. */
    stray: { count: number; example: string };
    /** Quantities below zero that were counted, because most of them are. */
    flipped: number;
    /** Rows that are in the file a second time. */
    copies: number;
  };
  /** Days in a log with clock times and no dates, when the clock going back shows them. */
  undatedDays?: number;
}

/**
 * What makes a trip.
 *   trip-column         each value of the trip column, for each picker
 *   trip-column-pauses  the same, and a new trip after a stop long enough to go
 *                       to the door and unload, or after a pause of `gapMin`:
 *                       for a trolley or a wave that keeps one number all day
 *   orders              each order is its own trip
 *   orders-chained      orders of one picker are one trip when they were picked
 *                       in turns, or too close together to go to the door between them
 *   pauses              a new trip after a pause of `gapMin`
 * A row without the id falls to the next rule by itself.
 */
export type TripRule = "trip-column" | "trip-column-pauses" | "orders" | "orders-chained" | "pauses";

/** What the trips look like, for a person to check before anything else. */
export interface TripSummary {
  /** The rule that was used. */
  rule: TripRule;
  /** True when it was our guess and not the person's choice. */
  auto: boolean;
  /** The pause that ended a trip, minutes. Null when the rule has none. */
  gapMin: number | null;
  trips: number;
  /** Medians over the trips. Minutes from the first pick to the last, null without a time of day. Orders is 0 without order numbers. */
  picksPerTrip: number;
  minutesPerTrip: number | null;
  ordersPerTrip: number;
  /** Share of the picks, 0..1, in trips longer than two hours or 300 picks. */
  outside: number;
  /** Every rule this log can be read by, with the trips it gives. */
  choices: { rule: TripRule; trips: number }[];
}

export interface TourOptions {
  /**
   * A pause that ends a trip, in minutes. For "pauses" (5 when missing) and
   * "trip-column-pauses" (20 when missing). The other rules don't use it.
   */
  gapMin?: number;
  /** What makes a trip. "auto" when missing. A rule the log has no column for falls back to "auto". */
  rule?: TripRule | "auto";
  /** False when the times are only row order (see PicksBuild.clock), so gaps mean nothing. */
  clock?: boolean;
}

// ───────────────────────────── doubts ─────────────────────────────

/**
 * What can be wrong with a reading that raised no error. `n`, `m` and
 * `example` are the numbers and the name for the sentence.
 */
export type DoubtKind =
  /** stop. "There is no time column, so we don't know the order of the picks." */
  | "no-time"
  /** stop. "There is no picker, order or trip column, so trips were cut by pauses alone." */
  | "no-trip-column"
  /** stop. "Half of the {n} trips have {m} picks or more. That is a whole shift, not one walk." */
  | "giant-trips"
  /** warn. "{n} of {m} trips have one pick. Either the column used for trips is really a line number, or each trip is a single pick and there is no order to improve." */
  | "one-pick-trips"
  /** stop. "In {n} of {m} trips every line has the same time, so the log doesn't show the walking order." */
  | "no-walk-order"
  /** stop. "None of the {n} rows could be placed on a floor." */
  | "nothing-placed"
  /** stop over 400 m, else warn. "An aisle comes out {n} m long. Check the bay length. If it is right, the bay may be another part of the code." */
  | "deep-floor"
  /** warn. "Only {n} of {m} bay positions are ever used. The bay is probably another part of the code." */
  | "sparse-bays"
  /** warn. "The {n} locations are scattered over a floor of {m}. The codes may not name real aisles and bays." */
  | "sparse-floor"
  /** warn. "The floor comes out as {n} aisles that are only {m} bays deep. The aisle and the bay may be swapped." */
  | "short-aisles"
  /** stop over half, else warn. "{n} of {m} locations look like dates, such as {example}. Excel may have changed them." */
  | "date-locations"
  /** warn. "Locations such as {example} are plain running numbers. They don't show an aisle and a bay." */
  | "opaque-locations"
  /** stop over half, else warn. "{n} of {m} rows were left out." The example, when there is one, is a location that doesn't fit. */
  | "many-left-out"
  /** warn. "Blank cells were filled from the row above, on {n} rows: {example}." The example names the columns. */
  | "filled-down"
  /** warn. "The column {example} has {n} different values. Every row was counted as a pick." */
  | "mixed-rows"
  /** warn. "The workbook has {n} other sheets that look like logs. We read {example}." */
  | "other-sheets"
  /** warn. "We read {n} sheets with the same columns as one log: {example}." */
  | "sheets-joined"
  /** warn. "We read the sheet {example}, which is not the first one." */
  | "not-first-sheet"
  /** warn. "{n} trips carry several orders that were picked in turns. We counted them as one walk." */
  | "orders-merged"
  /**
   * warn. "The column {example} is not used for trips: ..." and then by `reason`:
   * "per-row": "its value changes on every row."
   * "shared": "several people have the same value at once."
   * "splits-orders": "its value changes inside most orders."
   */
  | "trip-column-ignored"
  /**
   * warn. The log can be read two ways. `values` is [rule used, other rule], n and m the trips each gives.
   * orders-chained, orders: "Orders seem to be picked one after another on one cart: {n} trips. If each order was its own trip, there are {m}."
   * trip-column-pauses, trip-column: "The numbers in the trip column seem to be used again: with a new trip after each long stop there are {n}. Without, {m}."
   * trip-column, trip-column-pauses: "Each value of the trip column was counted as one trip: {n}. If a new trip starts after each long stop, there are {m}."
   */
  | "two-readings"
  /** stop when half of the orders have one pick, else warn. "There is no picker column, so {n} orders were counted as {n} trips. If several orders share a cart, the walk is much shorter." */
  | "no-picker-column"
  /**
   * stop over 40%, else warn. "{n} of {m} moves inside trips are faster than a person can walk. The times were not all recorded at the shelf,
   * so the order of the scans is not always the order of the walk, and the waste may be overstated."
   */
  | "scanned-later"
  /** warn. "The same locations come up under several values of the column {example}. If they are different shelves, add that column to the location." */
  | "zone-left-out"
  /** stop. "Half of the {n} trips last {m} hours or more. That is a whole shift, not one walk." */
  | "long-trips"
  /** stop over 2 m/s, else warn. "The log has {n} km of walking in {m} hours. Nobody walks that fast. The bay length or the aisle spacing is probably too large." */
  | "too-far-for-the-clock"
  /** warn. "{n} rows are dated far from the rest, such as {example}. They were left out." */
  | "stray-dates"
  /** warn. "{n} of {m} quantities are below zero, as in stock movements. They were counted as picks." */
  | "negative-quantities"
  /** warn. "Only rows with {values} in the column {example} were counted. {n} of {m} rows were left out." */
  | "rows-filtered"
  /** warn. "The codes start with {n} floors or buildings: {values}. Their aisles were laid side by side." */
  | "several-floors"
  /** warn. "The file has no column names. We went by what is in the columns." */
  | "no-header"
  /** warn. "Dates come in two styles: {n} rows with the day first, {m} with the month first." */
  | "mixed-dates"
  /** warn. "{n} rows have a negative quantity, such as {example}. They are returns, so they were left out." */
  | "returns"
  /**
   * warn. "{n} values of the column {example} are picked in turns by one person, so they were counted as {m} walks."
   * They are lists or boxes on one cart.
   */
  | "trips-merged"
  /** warn. "{n} numbers in the column {example} go from one person to the next without a stop. Each was counted as one walk." */
  | "trips-handed-over"
  /**
   * warn. "{n} rows have nothing in the column {example}. They were put with the trip their picker was on." When m > 0:
   * "{m} more had no trip near them and were counted apart."
   */
  | "blank-trips"
  /** warn. "{n} of {m} names have work in two places at once, so several people seem to share them. Each order or trip number was counted on its own." */
  | "shared-names"
  /** warn. "The column {example} looks like a cart or trip number but was not used. If it is one, choose it as the trip column." */
  | "unused-cart"
  /** warn. "Times are to the minute. Inside a minute the order of the file was taken as the order of the walk, so the waste is less certain." */
  | "minute-times"
  /** stop. "The time between two scans doesn't grow with the way between them. The picks were probably confirmed later, away from the shelf, so the order of the scans may not be the order of the walk." */
  | "even-scans"
  /** warn. "The times have no date and the clock goes back. The log was read as {n} days." */
  | "no-dates"
  /** warn. "{n} of {m} rows are in the file twice. Each was counted once." */
  | "repeated-rows"
  /** warn. "{n} quantities can't be read, such as {example}. Each was counted as 1." */
  | "bad-quantities"
  /** warn. "Aisles are named {values} and so on, with nothing between. They were laid side by side. {n} is the step between two names." */
  | "aisle-steps"
  /** warn. "Names such as {values} were read as the two sides of one aisle. That gives {n} aisles." */
  | "aisle-sides"
  /** warn, from the audit. "{n}% of the walk comes out as wasted. That is unusually high. Check the reading." */
  | "high-waste";

/** Something about the reading that makes the result unsafe to trust. */
export interface Doubt {
  kind: DoubtKind;
  /** "stop": the headline would mislead, so the person must look first. "warn": count, but say this beside the result. */
  level: "stop" | "warn";
  n?: number;
  m?: number;
  example?: string;
  /** For "rows-filtered", "several-floors", "aisle-steps", "aisle-sides", "two-readings", and for "other-sheets": the sheets left out. */
  values?: string[];
  /** For "trip-column-ignored". */
  reason?: "per-row" | "shared" | "splits-orders";
}
