import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { audit } from "../src/engine/audit";
import {
  ReadError,
  guessColumns,
  guessLocationPattern,
  locationValues,
  prepare,
  readTable,
  resultDoubts,
} from "../src/engine/ingest/index";
import { SAMPLE } from "../src/engine/synth";
import { DEFAULT_FLOOR, DEFAULT_PARAMS } from "../src/engine/types";
import type { AuditParams, ColumnMapping, Doubt, FloorParams, TourOptions, TripRule } from "../src/engine/types";
import { doubtLine, report, tripLines } from "./report";

const HELP = `qadam: count the steps a warehouse shift walked for nothing

  qadam audit <file.csv|.tsv|.xlsx> [options]   audit a pick log
  qadam sample [--seed N]                       print the made-up sample log as CSV

Options for audit
  --sheet <name>       read this sheet of a workbook
  --anyway             count even when the reading looks wrong
  --json               print everything as JSON instead of a summary
  --out <file>         write the JSON to a file as well
  --trips <rule>       what makes a trip (default auto): trip-column, trip-column-pauses,
                       orders, orders-chained or pauses
  --pause <min>        the pause that ends a trip, for the two rules with pauses
  --door <where>       left, middle, right or an aisle number from 0 (default left)
  --bay <m>            metres one bay takes along the aisle (default ${DEFAULT_FLOOR.bayLength})
  --pitch <m>          metres between aisle centre lines (default ${DEFAULT_FLOOR.aislePitch})
  --cross-every <n>    a middle cross aisle after every n bays (default none)
  --odd-even           bay 1 faces bay 2
  --paired             two aisle names share one walking aisle
  --cart <n>           most orders on one cart (default ${DEFAULT_PARAMS.cartOrders})
  --window <min>       orders share a cart if they start this close (default ${DEFAULT_PARAMS.batchWindowMin})
  --swaps <n>          most slot swaps to propose (default ${DEFAULT_PARAMS.maxSwaps})
  --speed <m/s>        walking speed for hours (default 1.2)
  --cost <per hour>    cost of an hour, to show money

Exit codes: 0 counted, 1 couldn't read the file, 2 the reading needs a look first.
Nothing is sent anywhere. The file is read on this machine.`;

function fail(msg: string, code = 1): never {
  console.error(msg);
  process.exit(code);
}

/** Options that stand alone. The word after them is something else. */
const FLAGS = new Set(["json", "anyway", "odd-even", "paired", "help"]);

function parseArgs(argv: string[]) {
  const pos: string[] = [];
  const opt: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!FLAGS.has(key) && next !== undefined && !next.startsWith("--")) {
        opt[key] = next;
        i++;
      } else opt[key] = true;
    } else pos.push(a);
  }
  return { pos, opt };
}

function num(opt: Record<string, string | true>, key: string, fallback: number): number {
  const v = opt[key];
  if (v === undefined) return fallback;
  const n = Number(v);
  if (v === true || !Number.isFinite(n)) fail(`--${key} needs a number.`);
  return n;
}

const RULES: (TripRule | "auto")[] = ["auto", "trip-column", "trip-column-pauses", "orders", "orders-chained", "pauses"];

function tourOptions(opt: Record<string, string | true>): TourOptions {
  const rule = opt.trips === undefined ? "auto" : RULES.find((r) => r === opt.trips);
  if (!rule) fail(`--trips needs one of: ${RULES.join(", ")}.`);
  const pause = opt.pause === undefined ? undefined : num(opt, "pause", 0);
  if (pause !== undefined && pause <= 0) fail("--pause needs a number of minutes above 0.");
  return { rule, gapMin: pause };
}

const READ_ERRORS: Record<string, string> = {
  empty: "This file is empty.",
  pdf: "This is a PDF. Export the pick log as CSV or Excel.",
  binary: "Couldn't read this file. It isn't text or an Excel workbook. Export the pick log as CSV or Excel.",
  "old-excel": "This is an old .xls workbook. Save it as .xlsx or CSV and try again.",
  "no-rows": "The file has a header but no rows.",
  "no-header": "Couldn't find a header row with column names.",
  zip: "This .xlsx file is damaged or isn't a workbook.",
};

// `qadam sample | head` closes the pipe early. That is not an error.
process.stdout.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code === "EPIPE") process.exit(0);
  throw e;
});

const { pos, opt } = parseArgs(process.argv.slice(2));
const cmd = pos[0];

if (!cmd || opt.help || cmd === "help") {
  console.log(HELP);
  process.exit(0);
}

if (cmd === "sample") {
  // No process.exit here: on a pipe it can cut the output short before it is flushed.
  process.stdout.write(SAMPLE.csv(opt.seed !== undefined ? num(opt, "seed", 1) : undefined));
} else if (cmd === "audit") {
  runAudit();
} else {
  fail(`Unknown command "${cmd}".\n\n${HELP}`);
}

/** The header behind each role. A location in several columns has their names joined. */
function columnNames(headers: string[], { locParts, rows: _, ...roles }: ColumnMapping): Record<string, string | null> {
  const names = Object.fromEntries(Object.entries(roles).map(([role, c]) => [role, c === null ? null : headers[c]]));
  return locParts ? { ...names, loc: locParts.map((c) => headers[c]).join(" + ") } : names;
}

function readAs(headers: string[], mapping: ColumnMapping): string {
  return Object.entries(columnNames(headers, mapping))
    .filter(([, name]) => name !== null)
    .map(([role, name]) => `${role}=${name}`)
    .join(", ");
}

function runAudit(): void {
const file = pos[1];
if (!file) fail("Which file? Usage: qadam audit <file>");

let bytes: Uint8Array;
try {
  bytes = new Uint8Array(readFileSync(file));
} catch {
  fail(`Couldn't open ${file}.`);
}

try {
  if (opt.sheet === true) fail("--sheet needs a name.");
  const table = readTable(bytes, basename(file), { sheet: opt.sheet });
  const sheets = table.meta.sheets ?? [];
  if (opt.sheet !== undefined && !sheets.some((s) => s.read && s.name === opt.sheet)) {
    fail(sheets.length ? `There is no sheet called ${opt.sheet}. Sheets: ${sheets.map((s) => s.name).join(", ")}` : "--sheet is for Excel workbooks.");
  }
  const guess = guessColumns(table);
  const split = (guess.mapping.locParts?.length ?? 0) >= 2;
  if (guess.mapping.loc === null && !split) {
    fail(`Couldn't tell which column holds the location. Columns: ${table.headers.join(", ")}`);
  }
  // Without times there is no order of picking, and nothing to count.
  if (guess.mapping.time === null && guess.mapping.date === null) {
    fail(`Couldn't tell which column holds the time of the pick. Columns: ${table.headers.join(", ")}`, 2);
  }
  const pattern = guessLocationPattern(locationValues(table, guess.mapping));

  const door = opt.door;
  const floorParams: FloorParams = {
    ...DEFAULT_FLOOR,
    bayLength: num(opt, "bay", DEFAULT_FLOOR.bayLength),
    aislePitch: num(opt, "pitch", DEFAULT_FLOOR.aislePitch),
    crossEvery: opt["cross-every"] !== undefined ? num(opt, "cross-every", 0) : null,
    oddEvenFacing: opt["odd-even"] === true,
    pairedRacks: opt.paired === true,
    depot:
      door === undefined || door === true
        ? "left"
        : door === "left" || door === "middle" || door === "right"
          ? door
          : num(opt, "door", 0),
  };
  const params: AuditParams = {
    cartOrders: num(opt, "cart", DEFAULT_PARAMS.cartOrders),
    batchWindowMin: num(opt, "window", DEFAULT_PARAMS.batchWindowMin),
    maxSwaps: num(opt, "swaps", DEFAULT_PARAMS.maxSwaps),
  };

  const tours = tourOptions(opt);
  const prep = prepare(table, guess.mapping, pattern, floorParams, tours);
  if (tours.rule !== "auto" && !prep.trips.choices.some((c) => c.rule === tours.rule)) {
    fail(`This log can't be cut by "${tours.rule}". It can by: ${prep.trips.choices.map((c) => c.rule).join(", ")}.`);
  }
  if (prep.picks.length === 0) fail("No pick could be placed on a floor. Check the location column.", 2);
  const stops = prep.doubts.filter((d) => d.level === "stop");
  if (stops.length > 0 && !opt.anyway) {
    fail(
      [
        `Not counted: this reading of ${basename(file)} looks wrong.`,
        ...prep.doubts.map((d) => `  ${doubtLine(d)}`),
        "",
        ...tripLines(prep.trips),
        `Read as: ${readAs(table.headers, guess.mapping)}.`,
        "To count it all the same, add --anyway.",
      ].join("\n"),
      2,
    );
  }
  const result = audit({
    layout: prep.floor.layout,
    stops: prep.floor.stops,
    picks: prep.picks,
    tours: prep.tours,
    params,
    noClock: prep.noClock,
  });
  const doubts: Doubt[] = [...prep.doubts, ...resultDoubts(result)];

  const full = {
    file: basename(file),
    reading: {
      format: table.meta,
      columns: columnNames(table.headers, guess.mapping),
      location: { roles: pattern.roles, fit: pattern.fit, rowFit: pattern.rowFit, examples: pattern.examples.slice(0, 3) },
      timeFormat: prep.timeFormat,
      issues: prep.issues,
      doubts,
      trips: prep.trips,
      unknownLocations: prep.floor.unknown.slice(0, 20),
    },
    floor: {
      ...prep.floor.layout,
      aisleNames: prep.floor.aisleNames,
      bays: prep.floor.bays,
      bayLength: floorParams.bayLength,
      paired: floorParams.pairedRacks,
      oddEven: floorParams.oddEvenFacing,
      crossEvery: floorParams.crossEvery,
      door: typeof floorParams.depot === "number" ? `aisle ${prep.floor.aisleNames[floorParams.depot] ?? floorParams.depot}` : floorParams.depot === "middle" ? "the middle" : `the ${floorParams.depot} end`,
    },
    result,
  };

  if (typeof opt.out === "string") writeFileSync(opt.out, JSON.stringify(full));
  if (opt.json) {
    process.stdout.write(JSON.stringify(full) + "\n");
  } else {
    console.log(
      report(full, {
        speed: num(opt, "speed", 1.2),
        cost: opt.cost !== undefined ? num(opt, "cost", 0) : null,
      }),
    );
  }
} catch (e) {
  if (e instanceof ReadError) fail(READ_ERRORS[e.code] ?? e.message);
  throw e;
}
}
