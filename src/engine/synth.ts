import { buildFloor, guessLocationPattern } from "./ingest/index";
import { distance, depotStop } from "./layout";
import { DEFAULT_FLOOR, type FloorParams, type Pick } from "./types";

/** Every option has a default. SAMPLE below sets a few of its own. */
export interface SynthOptions {
  seed?: number;
  /** Day the shift starts, YYYY-MM-DD. */
  date?: string;
  /** Hour of the day the shift starts. */
  startHour?: number;
  /** Walking aisles. With `pairedRacks` each one has two rack names. */
  aisles?: number;
  /** A, B, C or 01, 02, 03 (numbers also pad the bay). */
  aisleNames?: "letters" | "numbers";
  bays?: number;
  levels?: number;
  /** Blocks along the aisle: 1 has cross aisles at the front and back only. */
  blocks?: number;
  pairedRacks?: boolean;
  /** Names, or how many. */
  pickers?: string[] | number;
  orders?: number;
  skus?: number;
  /** Mean lines on an order, between 1 and 14. */
  meanLines?: number;
  /** Orders carried on one trip. More than 1 implies a tour column. */
  ordersPerTour?: number;
  tourColumn?: boolean;
  /** Share of trips that carry two or three orders at once, 0..1. More than 0 implies a tour column. */
  carts?: number;
  /** Share of trips picked in the order the lines were typed in. */
  unsorted?: number;
}

const NAMES = ["Dilnoza", "Marco", "Aziz", "Léa", "Timur", "Sofia", "Jamshid", "Inès", "Pablo", "Nodira"];
const WALK = 1.2; // m/s

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function letters(i: number): string {
  let s = "";
  for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

/** The floor numbers that match what `synthCsv(opts)` describes. */
export function synthFloor(opts: SynthOptions = {}): FloorParams {
  const { blocks = 1, bays = 30, pairedRacks = false } = opts;
  return { ...DEFAULT_FLOOR, pairedRacks, crossEvery: blocks > 1 ? Math.ceil(bays / blocks) : null };
}

/** A made-up pick log as CSV text. The same options give the same text. */
export function synthCsv(opts: SynthOptions = {}): string {
  const {
    seed = 2026,
    date = "2026-10-13",
    startHour = 6,
    aisles = 20,
    aisleNames = "letters",
    bays = 30,
    levels = 4,
    pairedRacks = false,
    orders = 820,
    skus = 1800,
    meanLines = 5,
    ordersPerTour = 1,
    unsorted = 0.17,
    carts = 0,
  } = opts;
  const tourColumn = opts.tourColumn ?? (ordersPerTour > 1 || carts > 0);
  const names =
    typeof opts.pickers === "number"
      ? Array.from({ length: opts.pickers }, (_, i) => NAMES[i % NAMES.length] + (i < NAMES.length ? "" : ` ${Math.floor(i / NAMES.length) + 1}`))
      : (opts.pickers ?? NAMES);
  const rand = mulberry32(seed);
  const int = (n: number) => Math.floor(rand() * n);
  // Hours and carts draw from their own numbers, so they don't change what gets ordered.
  const other = mulberry32(seed ^ 0x5bd1e995);

  // Every place on the floor, then items put down with no thought for how often they sell.
  const racks = pairedRacks ? aisles * 2 : aisles;
  const places: string[] = [];
  for (let a = 0; a < racks; a++) {
    for (let b = 1; b <= bays; b++) {
      for (let l = 1; l <= levels; l++) {
        places.push(
          aisleNames === "letters" ? `${letters(a)}-${b}-${l}` : `${String(a + 1).padStart(2, "0")}-${String(b).padStart(3, "0")}-${l}`,
        );
      }
    }
  }
  const plan = buildFloor(places.map((loc) => ({ loc }) as Pick), guessLocationPattern(places), synthFloor(opts));
  for (let i = places.length - 1; i > 0; i--) {
    const j = int(i + 1);
    [places[i], places[j]] = [places[j], places[i]];
  }
  const items = Math.min(skus, places.length);
  // Item i is the i-th best seller. Its number says nothing about that.
  const codes = Array.from({ length: items }, (_, i) => `SKU-${10000 + ((i * 7919 + 1373) % 89989)}`);
  const upTo = new Float64Array(items);
  let sum = 0;
  for (let i = 0; i < items; i++) upTo[i] = sum += 1 / Math.pow(i + 6, 1);
  const item = () => {
    const x = rand() * sum;
    let lo = 0;
    let hi = items - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (upTo[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  // 1 to 14 lines, most orders small.
  const lines = () => {
    let u = 1;
    for (let k = 0; k < 13; k++) if (rand() < (meanLines - 1) / 13) u += 1;
    const skew = rand();
    return Math.max(1, Math.min(14, Math.round(u * (0.35 + 1.3 * skew * skew + 0.43 * skew))));
  };

  const start = Date.parse(`${date}T00:00:00Z`) + startHour * 3_600_000;
  const people = names.map((name, i) => ({
    name,
    at: start + (20 + int(160)) * 1000,
    // Two of the crew work through the list as it was typed far more often.
    unsorted: i % 10 === 2 || i % 10 === 7 ? Math.min(1, unsorted * 3.2) : unsorted,
    breakAt: start + (3.5 + rand()) * 3_600_000,
    rested: false,
    // Most stay to the end. Some have a shorter day.
    until: start + (i % 3 === 1 ? 6.2 + other() * 1.2 : 7.4 + other() * 0.4) * 3_600_000,
    pace: 0.94 + rand() * 0.14,
  }));

  interface Line {
    t: number;
    text: string;
  }
  const out: Line[] = [];
  const depot = depotStop(plan.layout);
  const firstOrder = 48210;
  let trip = 0;
  for (let o = 0; o < orders; ) {
    const staying = people.filter((p) => p.at < p.until);
    const who = (staying.length ? staying : people).reduce((a, b) => (b.at < a.at ? b : a));
    if (!who.rested && who.at >= who.breakAt) {
      who.at += (28 + int(7)) * 60_000;
      who.rested = true;
      continue;
    }
    trip++;
    const load: { order: string; place: string; sku: string; qty: number }[] = [];
    const several = carts > 0 && other() < carts ? 2 + Math.floor(other() * 2) : ordersPerTour;
    for (let k = 0; k < several && o < orders; k++, o++) {
      const chosen = new Set<number>();
      const want = Math.min(items, lines());
      while (chosen.size < want) chosen.add(item());
      for (const i of chosen) {
        load.push({ order: `SO-${firstOrder + o}`, place: places[i], sku: codes[i], qty: 1 + (rand() < 0.35 ? int(4) + 1 : 0) + (rand() < 0.05 ? 5 : 0) });
      }
    }
    // A basic system sorts the list by location code, as text: C-17 comes before C-3.
    if (rand() >= who.unsorted) load.sort((a, b) => (a.place < b.place ? -1 : a.place > b.place ? 1 : 0));

    let here = depot;
    let at = who.at;
    for (const l of load) {
      const stop = plan.stops[l.place];
      at += (distance(plan.layout, here, stop) / (WALK * who.pace) + 8 + rand() * 17) * 1000;
      here = stop;
      const cells = [new Date(Math.floor(at / 1000) * 1000).toISOString().slice(0, 19).replace("T", " "), who.name];
      if (tourColumn) cells.push(`T-${String(trip).padStart(5, "0")}`);
      cells.push(l.order, l.place, l.sku, String(l.qty));
      out.push({ t: at, text: cells.join(",") });
    }
    // Walk back, drop the goods, take the next list.
    who.at = at + (distance(plan.layout, here, depot) / (WALK * who.pace) + 15 + rand() * 40) * 1000;
  }

  out.sort((a, b) => a.t - b.t);
  const header = ["picked_at", "picker", ...(tourColumn ? ["tour_id"] : []), "order_no", "location", "sku", "qty"].join(",");
  return `${header}\n${out.map((l) => l.text).join("\n")}\n`;
}

/**
 * The made-up shift the app opens on. Two lists in three come out in the
 * order the lines were typed in, which is what many systems do until someone
 * asks. Some trips take a cart with two or three orders.
 */
const SHIFT: SynthOptions = { orders: 820, unsorted: 0.65, carts: 0.4 };
export const SAMPLE: { name: string; fileName: string; csv: (seed?: number) => string; floor: FloorParams } = {
  name: "Sample warehouse",
  fileName: "sample-pick-log.csv",
  csv: (seed) => synthCsv({ ...SHIFT, seed }),
  floor: synthFloor(SHIFT),
};
