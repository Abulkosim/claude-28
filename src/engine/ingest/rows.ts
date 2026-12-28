import type { ColumnMapping, RowFilter, RowKinds, Table } from "../types";
import { isRowKind, isStatus, normHeader } from "./words";

const has = (words: string) => new RegExp(`(?:^| )(?:${words})(?: |$)`, "u");

const PICK = has(
  "pick|picks|picked|picking|pck|pik|отбор|отбора|отобран\\p{L}*|комплектац\\p{L}*|скомплектован\\p{L}*|подбор|подобран\\p{L}*|сборка|собран\\p{L}*|terish|terim|terildi|yigish|yigildi|териш|терилди|йиғиш|toplama|toplandi|kommission\\p{L}*|entnahme|prelevement|preparation|prepare|preparado|recoleccion|surtido|separacao|separado|prelievo|prelevato|pobranie|pobrano|kompletacja|відбір|відібрано|іріктеу",
);
const PICK_CJK = /拣货|拣选|已拣|ピッキング/;
// "Replenishment pick", "Pick cancelled": these win over the word "pick".
const NOT = has(
  "not|no|un\\p{L}*|cancel\\p{L}*|void\\p{L}*|revers\\p{L}*|return\\p{L}*|open|new|pending|planned|released|waiting|failed|replen\\p{L}*|put|putaway|load|loading|loadings|packing|transfer|transfers|count\\p{L}*|inventor\\p{L}*|receiv\\p{L}*|receipt|move|moved|не|отмен\\p{L}*|возврат\\p{L}*|пополнени\\p{L}*|размещени\\p{L}*|новый|ожидает|bekor|qaytarish|storniert|annule|cancelado|anulowan\\p{L}*",
);
const NOT_CJK = /取消|未|退|补货|上架|盘点/;
/** What becomes of a line after it was picked. Only a status says this. */
const DONE = has(
  "done|complete|completed|confirmed|finished|closed|packed|shipped|staged|loaded|short|выполнен\\p{L}*|завершен\\p{L}*|подтвержден\\p{L}*|упакован\\p{L}*|отгружен\\p{L}*|готово|закрыт\\p{L}*|bajarildi|tugadi|yakunlandi|erledigt|abgeschlossen|termine|terminado|completado|zakonczon\\p{L}*",
);
const DONE_CJK = /完成|已发货|已打包/;

/** Columns that only say yes or no: this line was cancelled. Blank and "no" are picks. */
const FLAG = has(
  "cancell?ed|is cancell?ed|cancel|cancel flag|cancelled flag|void|voided|is void|is voided|void flag|deleted|is deleted|delete flag|deletion|reversed|is reversed|reversal|rejected|not picked|storno|storniert|geloscht|отменен\\p{L}*|отмена|удален\\p{L}*|пометка удаления|сторно|аннулирован\\p{L}*|bekor|bekor qilingan|bekor qilindi|ochirilgan|бекор|бекор қилинган|ўчирилган|annule|annulee|supprime|anulado|cancelado|eliminado|iptal|iptal edildi|silindi|anulowan\\p{L}*|usuniet\\p{L}*|annullato|geannuleerd|скасован\\p{L}*|жойылған",
);
const FLAG_CJK = /^(?:是否)?(?:已)?(?:取消|作废|删除|冲销)|キャンセル|取消|削除/;
/** True for "cancelled", "is_void" and the like. */
export const isFlag = (header: string): boolean => FLAG.test(normHeader(header)) || FLAG_CJK.test(normHeader(header));
const YES = /^(?:y|yes|1|true|t|x|✓|\+|on|да|д|истина|ha|xa|ҳа|ja|j|oui|o|si|s|sim|tak|evet|e|vero|verdadero|vrai|wahr|так|иә|是|已取消)$/u;
const NO = /^(?:|n|no|0|false|f|off|нет|н|ложь|yoq|йўқ|nein|non|nao|nie|hayir|h|falso|faux|falsch|ні|жоқ|否)$/u;
/** A cell that says by itself that the line is off, in a column of remarks. */
const OFF = has(
  "cancell?ed|canceled|voided|void|reversed|deleted|not picked|storniert|storno|отменен\\p{L}*|отмена|удален\\p{L}*|аннулирован\\p{L}*|сторно|bekor|бекор|annule|anulado|cancelado|iptal|anulowan\\p{L}*|annullato|скасован\\p{L}*",
);
const OFF_CJK = /取消|作废|キャンセル/;
const isOff = (value: string) => {
  const v = normHeader(value);
  return v.split(" ").length <= 4 && (OFF.test(v) || OFF_CJK.test(v));
};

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
    const flag = isFlag(header);
    const known = !flag && isRowKind(header);
    const counts = new Map<string, number>();
    for (const r of table.rows) {
      if (!known && counts.size > 12) return;
      if (!r.some((c) => c.trim() !== "")) continue;
      const v = (r[col] ?? "").trim();
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    const answers = [...counts.keys()].map(normAnswer);
    const total = [...counts.values()].reduce((n, c) => n + c, 0);
    const share = (is: (v: string) => boolean) => [...counts].reduce((n, [v, c]) => n + (is(v) ? c : 0), 0) / total;
    const listed = (pick: (v: string) => boolean) => out.push({ col, header, values: [...counts].map(([value, count]) => ({ value, count, pick: pick(value) })).sort((a, b) => b.count - a.count) });
    // More than half cancelled is no cancel flag, whatever it is called.
    if (flag && counts.size === 2 && answers.every((v) => YES.test(v) || NO.test(v)) && answers.some((v) => YES.test(v)) && answers.some((v) => NO.test(v))) {
      const yes = (v: string) => !NO.test(normAnswer(v));
      return void (share(yes) < 0.5 && listed((v) => !yes(v)));
    }
    if (!known && counts.size > 1 && counts.size <= 12 && share(isOff) > 0 && share(isOff) < 0.5 && counts.has("")) return void listed((v) => !isOff(v));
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

const normAnswer = (v: string) => (/^[\d✓+]$/.test(v.trim()) ? v.trim() : normHeader(v));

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
