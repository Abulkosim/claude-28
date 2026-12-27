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
  /** Batching lever: orders can share a cart only if they start within this many minutes. */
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
  /** Location code to stop. A pick whose loc is missing here is not in `picks`. */
  stops: Record<string, Stop>;
  picks: Pick[];
  tours: Tour[];
  params: AuditParams;
}

export interface TourResult {
  /** Metres, visiting the picks in the recorded order. The real walk was at least this. */
  walked: number;
  /** Metres with the plain S-shape rule. */
  sShape: number;
  /** Metres with the best order found. */
  best: number;
  /** Visiting order for `best`: a permutation of positions in tour.picks. */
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
    /** Distinct calendar days that have picks. */
    days: number;
    spanStart: number;
    spanEnd: number;
  };
  /** Totals over the whole log, metres. */
  metres: {
    /** As recorded. */
    walked: number;
    sShape: number;
    /** Same tours, best order. walked - best is the headline waste. */
    best: number;
    /** Orders re-batched onto carts, best order. */
    batched: number;
    /** Same tours, best order, after the proposed swaps. */
    slotted: number;
    /** Swaps, then re-batched, best order. */
    combined: number;
  };
  /** Share of tours (0..1) whose best route is proven shortest. */
  exactShare: number;
  /** One per input tour, same order. */
  tours: TourResult[];
  batching: {
    /** False when the log has no order ids, so there is nothing to put on a shared cart. */
    available: boolean;
    tours: BatchTour[];
    /** True when the log already carries more than one order on most tours. */
    alreadyBatched: boolean;
  };
  slotting: {
    swaps: Swap[];
    /** curve[k] is the `best` total after the first k swaps. curve[0] === metres.best. */
    curve: number[];
    /** Location to stop after all swaps. */
    stops: Record<string, Stop>;
  };
  pickers: PickerResult[];
  /** How long the audit took, milliseconds. */
  ms: number;
}

export interface Progress {
  stage: "routes" | "batching" | "slotting" | "combined";
  done: number;
  total: number;
}

// ───────────────────────────── reading a file ─────────────────────────────

export interface Table {
  headers: string[];
  rows: string[][];
  meta: {
    format: "csv" | "tsv" | "xlsx";
    /** For text files. */
    delimiter?: string;
    encoding?: string;
    /** For xlsx. */
    sheet?: string;
    /** 0-based index of the header line in the file. */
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
export type ColumnMapping = Record<Role, number | null> & { locParts?: number[] };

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
}

export interface TourOptions {
  /** With no tour or order column, a new tour starts after a gap this long. Minutes. */
  gapMin: number;
}
