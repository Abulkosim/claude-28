import { audit } from "../../engine/audit";
import { guessColumns, guessLocationPattern, prepare, readTable } from "../../engine/ingest/index";
import { SAMPLE } from "../../engine/synth";
import { DEFAULT_PARAMS } from "../../engine/types";
import type { Case } from "./data";

/** The sample the app opens on, through the real reader and the real audit. */
export async function realCase(): Promise<Case> {
  const table = await readTable(new TextEncoder().encode(SAMPLE.csv()), SAMPLE.fileName);
  const { mapping } = guessColumns(table);
  const pattern = guessLocationPattern(table.rows.map((r) => r[mapping.loc!] ?? ""));
  const { picks, tours, floor } = prepare(table, mapping, pattern, SAMPLE.floor);
  const input = { layout: floor.layout, stops: floor.stops, picks, tours, params: DEFAULT_PARAMS };
  return { input, result: audit(input), aisleNames: floor.aisleNames };
}
