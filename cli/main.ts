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
} from "../src/engine/ingest/index";
import { SAMPLE, synthCsv } from "../src/engine/synth";
import { DEFAULT_FLOOR, DEFAULT_PARAMS } from "../src/engine/types";
import type { AuditParams, FloorParams } from "../src/engine/types";
import { report } from "./report";

const HELP = `qadam: count the steps a warehouse shift walked for nothing

  qadam audit <file.csv|.tsv|.xlsx> [options]   audit a pick log
  qadam sample [--seed N]                       print the made-up sample log as CSV

Options for audit
  --json               print everything as JSON instead of a summary
  --out <file>         write the JSON to a file as well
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

Nothing is sent anywhere. The file is read on this machine.`;

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  const pos: string[] = [];
  const opt: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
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
  process.stdout.write(opt.seed !== undefined ? synthCsv({ seed: num(opt, "seed", 1) }) : SAMPLE.csv());
} else if (cmd === "audit") {
  runAudit();
} else {
  fail(`Unknown command "${cmd}".\n\n${HELP}`);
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
  const table = readTable(bytes, basename(file));
  const guess = guessColumns(table);
  const split = (guess.mapping.locParts?.length ?? 0) >= 2;
  if (guess.mapping.loc === null && !split) {
    fail(`Couldn't tell which column holds the location. Columns: ${table.headers.join(", ")}`);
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

  const prep = prepare(table, guess.mapping, pattern, floorParams);
  if (prep.picks.length === 0) fail("No pick could be placed on a floor. Check the location column.");
  const result = audit({
    layout: prep.floor.layout,
    stops: prep.floor.stops,
    picks: prep.picks,
    tours: prep.tours,
    params,
  });

  const full = {
    file: basename(file),
    reading: {
      format: table.meta,
      columns: Object.fromEntries(
        (Object.entries(guess.mapping) as [string, number | number[] | null | undefined][]).map(([role, i]) => [
          role === "locParts" ? "loc" : role,
          i === null || i === undefined
            ? null
            : Array.isArray(i)
              ? i.map((k) => table.headers[k]).join(" + ")
              : table.headers[i],
        ]).filter(([role, v], _, all) => !(role === "loc" && v === null && all.some(([r, x]) => r === "loc" && x !== null))),
      ),
      location: { roles: pattern.roles, fit: pattern.fit, examples: pattern.examples.slice(0, 3) },
      timeFormat: prep.timeFormat,
      issues: prep.issues,
      unknownLocations: prep.floor.unknown.slice(0, 20),
    },
    floor: { ...prep.floor.layout, aisleNames: prep.floor.aisleNames, bays: prep.floor.bays },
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
