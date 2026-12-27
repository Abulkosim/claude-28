import type { ColumnMapping, RowFilter, RowKinds, Table } from "../types";
import { isRowKind, isStatus, normHeader } from "./words";

const has = (words: string) => new RegExp(`(?:^| )(?:${words})(?: |$)`, "u");

const PICK = has(
  "pick|picks|picked|picking|pck|pik|отбор|отбора|отобран\\p{L}*|комплектац\\p{L}*|скомплектован\\p{L}*|подбор|подобран\\p{L}*|сборка|собран\\p{L}*|terish|terim|terildi|yigish|yigildi|териш|терилди|йиғиш|toplama|toplandi|kommission\\p{L}*|entnahme|prelevement|preparation|prepare|preparado|recoleccion|surtido|separacao|separado|prelievo|prelevato|pobranie|pobrano|kompletacja|відбір|відібрано|іріктеу",
);
const PICK_CJK = /拣货|拣选|已拣|ピッキング/;
// "Replenishment pick", "Pick cancelled": these win over the word "pick".
const NOT = has(
  "not|no|un\\p{L}*|cancel\\p{L}*|void\\p{L}*|revers\\p{L}*|return\\p{L}*|open|new|pending|planned|released|waiting|failed|replen\\p{L}*|put|putaway|count\\p{L}*|inventor\\p{L}*|receiv\\p{L}*|receipt|move|moved|не|отмен\\p{L}*|возврат\\p{L}*|пополнени\\p{L}*|размещени\\p{L}*|новый|ожидает|bekor|qaytarish|storniert|annule|cancelado|anulowan\\p{L}*",
);
const NOT_CJK = /取消|未|退|补货|上架|盘点/;
/** What becomes of a line after it was picked. Only a status says this. */
const DONE = has(
  "done|complete|completed|confirmed|finished|closed|packed|shipped|staged|loaded|short|выполнен\\p{L}*|завершен\\p{L}*|подтвержден\\p{L}*|упакован\\p{L}*|отгружен\\p{L}*|готово|закрыт\\p{L}*|bajarildi|tugadi|yakunlandi|erledigt|abgeschlossen|termine|terminado|completado|zakonczon\\p{L}*",
);
const DONE_CJK = /完成|已发货|已打包/;

type Sense = "pick" | "done" | "not" | null;
function senseOf(value: string): Sense {
  const v = normHeader(value);
  if (NOT.test(v) || NOT_CJK.test(v)) return "not";
  if (PICK.test(v) || PICK_CJK.test(v)) return "pick";
  return DONE.test(v) || DONE_CJK.test(v) ? "done" : null;
}

/**
 * The columns that say what kind of row each one is, with their values, the
 * most common first. `pick` marks the values that name picks, as far as the
 * words tell. When none is marked, the words told nothing.
 */
export function rowKinds(table: Table, mapping: ColumnMapping): RowKinds[] {
  const { rows: _, locParts = [], ...roles } = mapping;
  const used = new Set<number | null>([...Object.values(roles), ...locParts]);
  const out: RowKinds[] = [];
  table.headers.forEach((header, col) => {
    if (used.has(col)) return;
    const known = isRowKind(header);
    const counts = new Map<string, number>();
    for (const r of table.rows) {
      if (!known && counts.size > 12) return;
      if (!r.some((c) => c.trim() !== "")) continue;
      const v = (r[col] ?? "").trim();
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    if ([...counts.keys()].filter(Boolean).length < 2 || counts.size > 25) return;
    const senses = new Map([...counts.keys()].map((v) => [v, senseOf(v)]));
    const all = [...senses.values()];
    // Under any name, PICK beside PUTAWAY says what the column is.
    if (!known && !(all.includes("pick") && all.includes("not") && all.every((s) => s !== null))) return;
    const status = isStatus(header);
    // "Completed" and "Cancelled" settle a status without the word "pick", if nothing else is in it.
    const told = all.includes("pick") || (status && all.includes("done") && all.every((s) => s !== null));
    const values = [...counts].map(([value, count]) => {
      const s = senses.get(value);
      return { value, count, pick: told && (s === "pick" || (status && s === "done")) };
    });
    out.push({ col, header, values: values.sort((a, b) => b.count - a.count) });
  });
  return out;
}

/** The rows to keep, or null when nothing says that some rows are not picks. */
export function guessRows(table: Table, mapping: ColumnMapping): RowFilter | null {
  for (const { col, values } of rowKinds(table, mapping)) {
    const keep = values.filter((v) => v.pick).map((v) => v.value);
    if (keep.length && keep.length < values.length) return { col, keep };
  }
  return null;
}

/** True for the rows that the mapping counts. */
export function keeper({ rows }: ColumnMapping): (row: string[]) => boolean {
  if (!rows) return () => true;
  const keep = new Set(rows.keep);
  return (row) => keep.has((row[rows.col] ?? "").trim());
}
