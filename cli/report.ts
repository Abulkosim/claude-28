import type { AuditResult, Issue, Layout } from "../src/engine/types";

export interface Full {
  file: string;
  reading: {
    columns: Record<string, string | null>;
    location: { roles: string[]; fit: number; examples: { code: string; tokens: string[] }[] };
    timeFormat: string | null;
    issues: Issue[];
    unknownLocations: { code: string; count: number }[];
  };
  floor: Layout & { aisleNames: string[]; bays: number };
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

/** The verdict as plain text. The point first. */
export function report(full: Full, opts: { speed: number; cost: number | null }): string {
  const r = full.result;
  const m = r.metres;
  const waste = m.walked - m.best;
  const c = r.counts;
  const out: string[] = [];
  const day = new Date(c.spanStart).toISOString().slice(0, 10);
  const lastDay = new Date(c.spanEnd).toISOString().slice(0, 10);

  out.push(`${full.file}, ${day}${lastDay !== day ? ` to ${lastDay}` : ""}`);
  out.push("");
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
  out.push("");
  out.push("Ways to get it back");
  const row = (name: string, saved: number, note: string) =>
    `  ${name.padEnd(28)}${("-" + km(saved)).padStart(10)}   ${note}`;
  out.push(row("Pick in a better order", waste, "a sort rule on the pick list, no moves"));
  if (r.batching.available) {
    out.push(row("Put orders on one cart", m.walked - m.batched, "includes the better order"));
  }
  if (r.slotting.swaps.length > 0) {
    out.push(row(`Move fast items closer`, m.walked - m.slotted, `${r.slotting.swaps.length} swaps, includes the better order`));
  }
  out.push(row("All together", m.walked - m.combined, ""));
  if (r.slotting.swaps.length > 0) {
    out.push("");
    out.push("First swaps");
    for (const s of r.slotting.swaps.slice(0, 5)) {
      out.push(`  ${s.a} (${s.aVisits} visits) with ${s.b} (${s.bVisits} visits), saves ${km(s.gain)}`);
    }
  }
  out.push("");
  out.push("How this was counted");
  out.push("  Walked: door, the picks in the order they were scanned, door, by the shortest way.");
  out.push("  The real walk was at least this long.");
  out.push(
    r.exactShare >= 0.999
      ? "  Best order: proven shortest for every trip."
      : `  Best order: proven shortest for ${(r.exactShare * 100).toFixed(0)}% of trips, best found for the rest.`,
  );
  out.push("  Not counted: lifts and ladders, waiting, searching, one-way aisles, bin sizes.");

  const skipped = full.reading.issues.reduce((n, i) => n + i.count, 0);
  const unknown = full.reading.unknownLocations.reduce((n, u) => n + u.count, 0);
  if (skipped + unknown > 0) {
    out.push("");
    const parts = full.reading.issues.map((i) => `${i.count} ${i.kind}`);
    if (unknown > 0) parts.push(`${unknown} with a location that didn't fit`);
    out.push(`Skipped ${skipped + unknown} rows: ${parts.join(", ")}.`);
  }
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
