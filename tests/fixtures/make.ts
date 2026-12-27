/**
 * Writes the made-up files in this folder. Same bytes every run.
 *   npx tsx tests/fixtures/make.ts [folder]
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { strToU8, zipSync } from "fflate";
import { guessLocationPattern, prepare, readTable } from "../../src/engine/ingest/index.ts";
import { depotStop, distance, routeLength } from "../../src/engine/layout.ts";
import { routeBest, routeSShape } from "../../src/engine/routing/index.ts";
import { synthCsv, synthFloor, type SynthOptions } from "../../src/engine/synth.ts";
import { SHAPES } from "./shapes.ts";

const out = process.argv[2] ?? fileURLToPath(new URL(".", import.meta.url));
const save = (name: string, data: string | Uint8Array) => {
  writeFileSync(join(out, name), data);
  console.log(`${name}  ${typeof data === "string" ? new TextEncoder().encode(data).length : data.length} bytes`);
};

/** The generated log as cells, without its header. */
const log = (o: SynthOptions) => synthCsv(o).trim().split("\n").slice(1).map((l) => l.split(","));
const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

// ── sklad-smena.csv: Windows-1251, semicolons, a title above and a total below ──

/** Windows-1251 bytes. Throws on a character the encoding doesn't have. */
function cp1251(text: string): Uint8Array {
  return Uint8Array.from([...text].map((c) => {
    const n = c.charCodeAt(0);
    if (n < 128) return n;
    if (n >= 0x410 && n <= 0x44f) return n - 0x410 + 0xc0;
    const other = { ё: 0xb8, Ё: 0xa8, "№": 0xb9 }[c];
    if (other === undefined) throw new Error(`no ${c} in windows-1251`);
    return other;
  }));
}

const GOODS = ["Болт М8х40", "Гайка М10", "Шайба 12", "Кабель ВВГ 3х2.5", "Лампа LED 9Вт", "Перчатки х/б", "Скотч 48 мм", "Саморез 4.2х16", "Краска белая 2.5 кг", "Щётка по металлу"];
{
  const rows = log(SHAPES["sklad-smena.csv"].synth);
  let total = 0;
  const body = rows.map(([at, who, order, loc, sku, qty]) => {
    const [y, m, d] = at.slice(0, 10).split("-");
    total += Number(qty);
    // 1C prints pieces with three decimals.
    return [`${d}.${m}.${y} ${at.slice(11)}`, who, order.replace("SO-", "ЗК-"), loc, sku.replace("SKU-", ""), GOODS[hash(sku) % GOODS.length], `${qty},000`].join(";");
  });
  const lines = [
    "Отчёт по отбору за смену;;;;;;",
    "Склад №2, период: 14.10.2026 - 14.10.2026;;;;;;",
    "Дата и время;Комплектовщик;Номер заказа;Ячейка;Артикул;Наименование;Кол-во",
    ...body,
    `Итого;;;;;;${total},000`,
  ];
  save("sklad-smena.csv", cp1251(`${lines.join("\r\n")}\r\n`));
}

// ── wave-export.xlsx: a title, real dates, waves of several orders ──

{
  const rows = log(SHAPES["wave-export.xlsx"].synth);
  const strings = new Map<string, number>();
  let uses = 0;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const str = (ref: string, s: string, style = 0) => {
    uses++;
    if (!strings.has(s)) strings.set(s, strings.size);
    return `<c r="${ref}" s="${style}" t="s"><v>${strings.get(s)}</v></c>`;
  };
  const head = ["Pick time", "Wave", "Picker", "Order", "Bin", "Item", "Units"];
  const xml = [
    `<row r="1">${str("A1", "Wave export, DC 2, 15 October 2026", 2)}</row>`,
    // Row 2 is blank, and left out of the file as Excel does.
    `<row r="3">${head.map((h, i) => str(`${"ABCDEFG"[i]}3`, h, 2)).join("")}</row>`,
    ...rows.map(([at, who, tour, order, loc, sku, qty], i) => {
      const r = i + 4;
      const serial = Date.parse(`${at.replace(" ", "T")}Z`) / 86_400_000 + 25569;
      return `<row r="${r}"><c r="A${r}" s="1"><v>${Number(serial.toFixed(10))}</v></c>${str(`B${r}`, tour.replace("T-0", "W-"))}${str(`C${r}`, who)}${str(`D${r}`, order)}${str(`E${r}`, loc)}${str(`F${r}`, sku)}<c r="G${r}"><v>${qty}</v></c></row>`;
    }),
  ].join("");
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const PKG = "http://schemas.openxmlformats.org/package/2006";
  const TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const doc = (s: string) => strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`);
  const files = {
    "[Content_Types].xml": doc(
      `<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${TYPE}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="${TYPE}.sharedStrings+xml"/></Types>`,
    ),
    "_rels/.rels": doc(`<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": doc(`<workbook ${NS} xmlns:r="${REL}"><sheets><sheet name="Picks" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": doc(
      `<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId3" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    ),
    "xl/styles.xml": doc(
      `<styleSheet ${NS}><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy\\ hh:mm:ss"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`,
    ),
    "xl/worksheets/sheet1.xml": doc(`<worksheet ${NS}><cols><col min="1" max="1" width="20" customWidth="1"/><col min="2" max="7" width="12" customWidth="1"/></cols><sheetData>${xml}</sheetData></worksheet>`),
    "xl/sharedStrings.xml": doc(`<sst ${NS} count="${uses}" uniqueCount="${strings.size}">${[...strings.keys()].map((s) => `<si><t>${esc(s)}</t></si>`).join("")}</sst>`),
  };
  // A zip stores local clock fields, so a local date gives the same bytes in every time zone.
  save("wave-export.xlsx", zipSync(files, { level: 6, mtime: new Date(2026, 9, 15, 14, 30) }));
}

// ── split-columns.csv: aisle, bay, level apart, tabs, American dates ──

{
  const rows = log(SHAPES["split-columns.csv"].synth).map(([at, who, order, loc, sku, qty]) => {
    const [y, m, d] = at.slice(0, 10).split("-").map(Number);
    const h = Number(at.slice(11, 13));
    return [`${m}/${d}/${y} ${h % 12 || 12}${at.slice(13)} ${h < 12 ? "AM" : "PM"}`, who, order, ...loc.split("-"), sku, qty].join("\t");
  });
  save("split-columns.csv", `${["Pick time", "User", "Order", "Aisle", "Bay", "Level", "Item", "Qty"].join("\t")}\n${rows.join("\n")}\n`);
}

// ── already-good.csv: every trip in the best order, or the plain serpentine when that is within 2% ──

{
  const o = SHAPES["already-good.csv"].synth;
  const table = readTable(strToU8(synthCsv(o)), "good.csv");
  const mapping = { time: 0, date: null, picker: 1, order: 2, tour: null, loc: 3, sku: 4, qty: 5 };
  const { picks, tours, floor } = prepare(table, mapping, guessLocationPattern(table.rows.map((r) => r[3])), synthFloor(o));
  const free = new Map<string, number>();
  const lines: { t: number; text: string }[] = [];
  for (const tour of tours) {
    const stops = tour.picks.map((i) => floor.stops[picks[i].loc]);
    const best = routeBest(floor.layout, stops);
    const snake = routeSShape(floor.layout, stops);
    const order = snake.length <= best.length * 1.02 ? snake.order : best.order;
    if (routeLength(floor.layout, stops, order) > best.length * 1.02) throw new Error("not good enough");
    let at = Math.max(tour.start, free.get(tour.picker) ?? 0);
    let here = stops[order[0]];
    for (const k of order) {
      const p = picks[tour.picks[k]];
      at += Math.round(distance(floor.layout, here, stops[k]) / 1.2 + 9 + (hash(p.sku + p.order) % 9)) * 1000;
      here = stops[k];
      lines.push({ t: at, text: [new Date(at).toISOString().slice(0, 19), p.picker, p.order, p.loc, p.sku, p.qty].join(",") });
    }
    // Back to the door, then out to the first pick of the next list.
    free.set(tour.picker, at + Math.round((distance(floor.layout, here, depotStop(floor.layout)) * 2) / 1.2 + 30) * 1000);
  }
  lines.sort((a, b) => a.t - b.t || (a.text < b.text ? -1 : 1));
  save("already-good.csv", `timestamp,picker,order_id,location,sku,quantity\n${lines.map((l) => l.text).join("\n")}\n`);
}

save("not-a-log.pdf", "%PDF-1.4\n% A made-up file. It is not a pick log.\n%%EOF\n");
save("empty.csv", "");
