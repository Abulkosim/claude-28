import type { SynthOptions } from "../../src/engine/synth.ts";

/** What each made-up log is built from. `synthFloor(synth)` gives the floor numbers that match it. */
export const SHAPES = {
  "sklad-smena.csv": {
    synth: { seed: 11, date: "2026-10-14", startHour: 8, aisles: 14, bays: 36, levels: 4, blocks: 2, aisleNames: "numbers", orders: 495, skus: 1100, pickers: ["Дильноза", "Марина", "Азиз", "Тимур", "Наталья", "Жамшид"] },
  },
  "wave-export.xlsx": {
    synth: { seed: 12, date: "2026-10-15", aisles: 9, bays: 28, levels: 4, pairedRacks: true, ordersPerTour: 4, orders: 595, skus: 1300, pickers: ["Marco", "Léa", "Aziz", "Sofia", "Pablo", "Nodira", "Timur"] },
  },
  "split-columns.csv": {
    synth: { seed: 13, date: "2026-10-16", aisles: 10, bays: 24, levels: 3, orders: 160, skus: 450, pickers: ["Inès", "Jamshid", "Marco"] },
  },
  "already-good.csv": {
    synth: { seed: 14, date: "2026-10-13", aisles: 12, bays: 20, levels: 3, orders: 75, meanLines: 8, skus: 400, pickers: ["Sofia", "Aziz", "Léa"] },
  },
} satisfies Record<string, { synth: SynthOptions }>;
