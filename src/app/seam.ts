/** What passes between the screens and the engine. Types, and the two errors. */
import type { AuditInput, AuditResult, ColumnGuess, ColumnMapping, Doubt, FloorBuild, FloorParams, Issue, LocationPattern, Progress, RowKinds, SheetInfo, TourOptions, TripSummary } from "../engine/types";
import type { Shift } from "../floor";

export type { Doubt };

/** Everything a person can change on "Check the reading". */
export interface Settings {
  mapping: ColumnMapping;
  pattern: LocationPattern;
  floor: FloorParams;
  /** What makes a trip. "auto" lets the reader choose. */
  trips: Pick<TourOptions, "rule" | "gapMin">;
  /** 03/04/2026 is the 4th of March. Only matters when the file itself can't settle it. */
  monthFirst: boolean;
}

/** A file that has been read into rows and columns, with our first guess. */
export interface Opened {
  id: string;
  /** The made-up warehouse the page opens on. */
  sample: boolean;
  fileName: string;
  rows: number;
  headers: string[];
  /** Up to three different values from each column. */
  samples: string[][];
  confidence: ColumnGuess["confidence"];
  /** For a workbook, all of its sheets. */
  sheets: SheetInfo[];
  settings: Settings;
}

export interface Dates {
  /** The numbers of a date in the order they were read, or "none" when the log has only a clock, or null for the rest. */
  order: ("day" | "month" | "year")[] | "none" | null;
  sep: string;
  /** Every date in the file reads both ways, so the order of day and month is a guess. */
  unsure: boolean;
  example: string;
}

/** What the settings give, light enough to ask for on every change. */
export interface Preview {
  floor: FloorBuild;
  /** The pattern with `fit` and `examples` worked out again. */
  pattern: LocationPattern;
  issues: Issue[];
  picks: number;
  tours: number;
  span: [number, number] | null;
  /** How the dates were read. */
  dates: Dates;
  /** What the person should know before they trust the numbers. */
  doubts: Doubt[];
  /** The times are only the order of the rows. */
  noClock: boolean;
  /** Columns that say what kind of row each one is. */
  kinds: RowKinds[];
  trips: TripSummary;
}

export interface Counted {
  opened: Opened;
  settings: Settings;
  input: AuditInput;
  result: AuditResult;
  shift: Shift;
  aisleNames: string[];
  issues: Issue[];
  unknown: FloorBuild["unknown"];
  /** Rows of the file that are not in the numbers. */
  lost: number;
  /** What still holds after the count, those the person counted with first. */
  doubts: Doubt[];
  noClock: boolean;
  trips: TripSummary;
}

export type Work = { stage: "reading"; done: number; total: number } | Progress;
export type OnWork = (w: Work) => void;

/** ReadError codes from the reader, two cases of "old-excel" that need other advice, and "unknown" for anything else. */
export type ReadCode = "empty" | "pdf" | "binary" | "old-excel" | "no-rows" | "no-header" | "zip" | "password" | "html" | "unknown";

export class ReadFailure extends Error {
  constructor(readonly code: ReadCode) {
    super(code);
  }
}

/** The count was called off, by the person or by a newer request. */
export class Stopped extends Error {}

/** The whole log's own calendar. A log with only a clock starts at the epoch. */
export const hasDates = (t: number) => t >= Date.UTC(1971, 0, 1);

/** A location is one column, or two or more joined. */
export const locationColumns = (m: ColumnMapping): number[] => (m.loc !== null ? [m.loc] : (m.locParts ?? []));
export const hasLocation = (m: ColumnMapping) => m.loc !== null || (m.locParts?.length ?? 0) > 1;

/** What the far side needs to find a file again: a File can be read as often as we like. */
export interface Source {
  id: string;
  /** null: the made-up warehouse. */
  file: File | null;
  /** One sheet of a workbook, when the person chose it. */
  sheet?: string;
}

/** A count before the drawing is made from it. Plain data, so it can cross from a worker. */
export type Tally = Omit<Counted, "opened" | "shift">;
