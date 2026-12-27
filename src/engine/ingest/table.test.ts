import * as fc from "fast-check";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { ReadError, readTable } from "./index";

const u8 = (s: string) => new TextEncoder().encode(s);
const read = (s: string, name = "log.csv") => readTable(u8(s), name);
const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    expect(e).toBeInstanceOf(ReadError);
    return (e as ReadError).code;
  }
  return "no error";
};
/** Russian letters to Windows-1251 bytes, by hand. */
const cp1251 = (s: string) =>
  Uint8Array.from([...s].map((c) => {
    const n = c.charCodeAt(0);
    if (n < 128) return n;
    if (c === "ё") return 0xb8;
    if (c === "№") return 0xb9;
    return n - 0x410 + 0xc0;
  }));

const HEAD = ["time", "picker", "location", "qty"];
const DATA = [
  ["2026-10-13 06:00", "Aziz", "A-1-1", "1"],
  ["2026-10-13 06:01", "Léa", "B-2-1", "2"],
  ["2026-10-13 06:02", "Aziz", "A-10-3", "5"],
];
const join = (d: string, rows: string[][], nl = "\n") => rows.map((r) => r.join(d)).join(nl) + nl;

describe("text files", () => {
  for (const [name, d] of [["comma", ","], ["semicolon", ";"], ["tab", "\t"], ["pipe", "|"]]) {
    for (const nl of ["\n", "\r\n"]) {
      it(`reads ${name} with ${nl === "\n" ? "LF" : "CRLF"}`, () => {
        const t = read(join(d, [HEAD, ...DATA], nl));
        expect(t.headers).toEqual(HEAD);
        expect(t.rows).toEqual(DATA);
        expect(t.meta).toEqual({ format: d === "\t" ? "tsv" : "csv", delimiter: d, encoding: "utf-8", headerRow: 0, totalRows: 3 });
      });
    }
  }

  it("reads quotes: delimiters, doubled quotes and newlines inside a field", () => {
    const t = read('time,sku,location\r\n06:00,"Bolt, 5"" long\r\nzinc",A-1-1\r\n06:01,"",A-1-2\r\n');
    expect(t.rows).toEqual([["06:00", 'Bolt, 5" long\r\nzinc', "A-1-1"], ["06:01", "", "A-1-2"]]);
  });

  it("keeps a stray quote as text", () => {
    expect(parseCsv('a,5" bolt,b\n"12 pipe,x,y\n', ",")).toEqual([["a", '5" bolt', "b"], ['"12 pipe', "x", "y"]]);
  });

  it("is not fooled by decimal commas in a semicolon file", () => {
    const t = read("ячейка;товар;кол-во\nA-1-1;x;1,5\nA-1-2;y;2,0\nA-1-3;z;3,25\n");
    expect(t.headers).toEqual(["ячейка", "товар", "кол-во"]);
    expect(t.rows[0]).toEqual(["A-1-1", "x", "1,5"]);
  });

  it("obeys Excel's sep= line", () => {
    const t = read("sep=|\nlocation|qty\nA-1|1\nA-2|2\n");
    expect(t.headers).toEqual(["location", "qty"]);
    expect(t.meta.headerRow).toBe(1);
  });

  it("drops a UTF-8 BOM and reads UTF-16 both ways", () => {
    const text = join(";", [["ячейка", "кол-во"], ["А-1", "1"], ["Б-2", "3"]]);
    const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...u8(text)]);
    expect(readTable(bom, "a.csv").headers[0]).toBe("ячейка");
    const wide = (le: boolean, mark: boolean) => {
      const out: number[] = [];
      for (const c of (mark ? "\ufeff" : "") + text) {
        const n = c.charCodeAt(0);
        out.push(...(le ? [n & 255, n >> 8] : [n >> 8, n & 255]));
      }
      return new Uint8Array(out);
    };
    for (const le of [true, false]) {
      const t = readTable(wide(le, true), "a.csv");
      expect(t.headers).toEqual(["ячейка", "кол-во"]);
      expect(t.meta.encoding).toBe(le ? "utf-16le" : "utf-16be");
    }
  });

  it("tells Windows-1251 from Windows-1252 and GB18030", () => {
    const ru = readTable(cp1251("Дата;Сотрудник;Ячейка;Артикул\n13.10.2026;Пётр;А-1-1;Болт №5\n13.10.2026;Ольга;Б-2-1;Гайка\n"), "a.csv");
    expect(ru.meta.encoding).toBe("windows-1251");
    expect(ru.headers).toEqual(["Дата", "Сотрудник", "Ячейка", "Артикул"]);
    expect(ru.rows[0]).toEqual(["13.10.2026", "Пётр", "А-1-1", "Болт №5"]);

    const fr = Uint8Array.from([..."Préparateur;Emplacement;Quantité\nInès;A-1;2\nLéa;A-2;1\n"].map((c) => c.charCodeAt(0)));
    const t = readTable(fr, "a.csv");
    expect(t.meta.encoding).toBe("windows-1252");
    expect(t.headers[0]).toBe("Préparateur");

    // 库位,数量 in GB18030, then plain rows
    const zh = new Uint8Array([0xbf, 0xe2, 0xce, 0xbb, 0x2c, 0xca, 0xfd, 0xc1, 0xbf, ...u8("\nA-1-1,2\nA-1-2,3\n")]);
    const z = readTable(zh, "a.csv");
    expect(z.meta.encoding).toBe("gb18030");
    expect(z.headers).toEqual(["库位", "数量"]);
  });

  it("finds the header under a title, a date range and blank lines", () => {
    const t = read("Отчёт по отбору;;;\nПериод:;01.10.2026;31.10.2026;\n\n;;;\nВремя;Сотрудник;Ячейка;Кол-во\n06:00;Азиз;A-1-1;1\n06:01;Азиз;A-1-2;1\n");
    expect(t.meta.headerRow).toBe(4);
    expect(t.headers).toEqual(["Время", "Сотрудник", "Ячейка", "Кол-во"]);
    expect(t.rows).toHaveLength(2);
  });

  it("finds a header with names it does not know", () => {
    const t = read("Monthly export\n\nfoo,bar,baz\n06:00,A-1-1,1\n06:01,A-1-2,1\n");
    expect(t.headers).toEqual(["foo", "bar", "baz"]);
  });

  it("drops a totals row and lone footers, not a product called Total", () => {
    const head = "time,sku,location,qty\n06:00,x,A-1-1,1\n06:01,y,A-1-2,4\n";
    expect(read(`${head}Total,,,5\n`).rows).toHaveLength(2);
    expect(read(`${head}Grand total: 2 rows,,,5\n\nPrinted by admin\n`).rows).toHaveLength(2);
    expect(read("время;товар;ячейка;кол-во\n06:00;x;A-1-1;1\n06:01;y;A-1-2;4\n;;Итого:;5\n").rows).toHaveLength(2);
    expect(read(`${head}06:02,Total Quartz 5W30,A-1-3,1\n`).rows).toHaveLength(3);
  });

  it("keeps blank rows in the middle in place and drops them at the end", () => {
    const t = read("time,location\n06:00,A-1\n\n06:01,A-2\n,\n,\n\n");
    expect(t.rows).toEqual([["06:00", "A-1"], [""], ["06:01", "A-2"]]);
    expect(t.meta.totalRows).toBe(2);
  });

  it("keeps short rows short and names columns the header forgot", () => {
    const t = read("time,location,qty\n06:00,A-1\n06:01,A-2,1,extra\n");
    expect(t.rows[0]).toEqual(["06:00", "A-1"]);
    expect(t.headers).toEqual(["time", "location", "qty", ""]);
  });

  it("reads one column with nothing but locations", () => {
    const t = read("location\nA-1-1\nA-1-2\n");
    expect(t.headers).toEqual(["location"]);
    expect(t.rows).toEqual([["A-1-1"], ["A-1-2"]]);
  });
});

describe("files that are not a table", () => {
  it("names what is wrong", () => {
    expect(code(() => readTable(new Uint8Array(), "a.csv"))).toBe("empty");
    expect(code(() => read("  \n \n"))).toBe("empty");
    expect(code(() => read("%PDF-1.7\n1 0 obj"))).toBe("pdf");
    expect(code(() => readTable(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]), "a.xls"))).toBe("old-excel");
    expect(code(() => read("<html><table><tr><td>1</td></tr></table></html>", "a.xls"))).toBe("old-excel");
    let x = 7;
    const noise = Uint8Array.from({ length: 4000 }, () => (x = (x * 1103515245 + 12345) & 0x7fffffff) >> 16);
    expect(code(() => readTable(noise, "a.bin"))).toBe("binary");
    expect(code(() => read("time,location,qty\n"))).toBe("no-rows");
    expect(code(() => read("2026-10-13 06:00,Aziz,A-1-1,1\n2026-10-13 06:01,Aziz,A-1-2,1\n"))).toBe("no-header");
    expect(code(() => read("A-1-1;5\nB-2-3;1\nB-2-4;1\n"))).toBe("no-header");
    expect(code(() => readTable(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]), "a.xlsx"))).toBe("zip");
    expect(code(() => readTable(zipSync({ "word/document.xml": strToU8("<x/>") }), "a.docx"))).toBe("zip");
  });
});

describe("property: what is written reads back identical", () => {
  const cell = fc.oneof(
    fc.string({ maxLength: 12 }),
    fc.string({ unit: "grapheme", maxLength: 8 }),
    fc.array(fc.constantFrom(",", ";", "\t", "|", '"', "\n", "\r\n", " ", "a", "я", "7"), { maxLength: 8 }).map((a) => a.join("")),
  );
  const table = fc.integer({ min: 2, max: 6 }).chain((w) => fc.array(fc.array(cell, { minLength: w, maxLength: w }), { minLength: 1, maxLength: 12 }));
  const write = (rows: string[][], d: string, nl: string, always: boolean[]) => {
    let k = 0;
    return rows
      .map((r) => r.map((c) => (always[k++ % always.length] || /[",;|\t\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(d))
      .join(nl);
  };
  const style = fc.tuple(fc.constantFrom(",", ";", "\t", "|"), fc.constantFrom("\n", "\r\n"), fc.array(fc.boolean(), { minLength: 1, maxLength: 7 }), fc.boolean());

  it("parser, any table", async () => {
    await fc.assert(
      fc.property(table, style, (rows, [d, nl, always, last]) => {
        expect(parseCsv(write(rows, d, nl, always) + (last ? nl : ""), d)).toEqual(rows);
      }),
      { numRuns: 1000 },
    );
  });

  it("whole reader, delimiter unknown", async () => {
    await fc.assert(
      fc.property(table, style, (body, [d, nl, always, last]) => {
        // A log always ends with a full row; blank or nearly blank last rows are dropped on purpose.
        const rows = [...body, body[0].map(() => "end")];
        const headers = rows[0].map((_, i) => `name ${"abcdef"[i]}`);
        const t = readTable(u8(write([headers, ...rows], d, nl, always) + (last ? nl : "")), "x.csv");
        expect(t.headers).toEqual(headers);
        expect(t.rows).toEqual(rows);
        expect(t.meta.delimiter).toBe(d);
      }),
      { numRuns: 1000 },
    );
  });
});

describe("xlsx", () => {
  const S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const book = (sheets: Record<string, string>, extra: { shared?: string[]; styles?: string; pr?: string } = {}) => {
    const names = Object.keys(sheets);
    const files: Record<string, Uint8Array> = {
      "xl/workbook.xml": strToU8(`<?xml version="1.0"?><workbook ${S}>${extra.pr ?? ""}<sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
      "xl/_rels/workbook.xml.rels": strToU8(`<Relationships>${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="x" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`),
    };
    names.forEach((n, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(`<?xml version="1.0"?><worksheet ${S}><sheetData>${sheets[n]}</sheetData></worksheet>`)));
    if (extra.shared) files["xl/sharedStrings.xml"] = strToU8(`<sst ${S}>${extra.shared.join("")}</sst>`);
    if (extra.styles) files["xl/styles.xml"] = strToU8(`<styleSheet ${S}>${extra.styles}</styleSheet>`);
    return zipSync(files);
  };
  const styles =
    '<numFmts count="2"><numFmt numFmtId="164" formatCode="dd\\.mm\\.yyyy\\ hh:mm"/><numFmt numFmtId="165" formatCode="000000"/></numFmts>' +
    '<cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="14"/><xf numFmtId="21"/><xf numFmtId="165"/></cellXfs>';

  it("reads shared strings, dates, sparse rows, inline strings and gaps between rows", () => {
    const bytes = book(
      {
        Picks:
          '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="inlineStr"><is><t>done</t></is></c></row>' +
          '<row r="2"><c r="A2" s="1"><v>46308.25</v></c><c r="B2" t="s"><v>4</v></c><c r="C2" t="inlineStr"><is><r><t>A-1</t></r><r><t>-1</t></r></is></c><c r="D2"><v>2</v></c><c r="E2" t="b"><v>1</v></c></row>' +
          '<row r="4"><c r="A4" s="1"><v>46308.2507060185</v></c><c r="C4" t="str"><f>"A"</f><v>A-2-1</v></c><c r="D4" s="0"/></row>',
      },
      { styles, shared: ["<si><t>time</t></si>", "<si><t>picker</t></si>", "<si><r><t>loca</t></r><r><t>tion</t></r></si>", "<si><t>qty</t></si>", "<si><t xml:space=\"preserve\">Tom &amp; J&#233;r</t><rPh sb=\"0\" eb=\"1\"><t>no</t></rPh></si>"] },
    );
    const t = readTable(bytes, "a.xlsx");
    expect(t.headers).toEqual(["time", "picker", "location", "qty", "done"]);
    expect(t.rows).toEqual([
      ["2026-10-13 06:00:00", "Tom & Jér", "A-1-1", "2", "TRUE"],
      [],
      ["2026-10-13 06:01:01", "", "A-2-1", "", ""],
    ]);
    expect(t.meta).toMatchObject({ format: "xlsx", sheet: "Picks", headerRow: 0, totalRows: 2 });
  });

  it("reads dates, bare times and zero-padded codes by their number format", () => {
    const row = (r: number, a: string, b: string, c: string) => `<row r="${r}"><c r="A${r}" s="2"><v>${a}</v></c><c r="B${r}" s="3"><v>${b}</v></c><c r="C${r}" s="4"><v>${c}</v></c></row>`;
    const head = '<row r="1"><c t="inlineStr"><is><t>date</t></is></c><c t="inlineStr"><is><t>time</t></is></c><c t="inlineStr"><is><t>bin</t></is></c></row>';
    const t = readTable(book({ S: head + row(2, "46308", "0.25", "10203") + row(3, "46308", "0.5", "10204") }, { styles }), "a.xlsx");
    expect(t.rows).toEqual([["2026-10-13 00:00:00", "06:00:00", "010203"], ["2026-10-13 00:00:00", "12:00:00", "010204"]]);
  });

  it("reads the 1904 date system", () => {
    const sheet = '<row r="1"><c t="inlineStr"><is><t>time</t></is></c><c t="inlineStr"><is><t>bin</t></is></c></row><row r="2"><c s="1"><v>44846.25</v></c><c t="inlineStr"><is><t>A-1</t></is></c></row>';
    expect(readTable(book({ S: sheet }, { styles, pr: '<workbookPr date1904="1"/>' }), "a.xlsx").rows[0][0]).toBe("2026-10-13 06:00:00");
  });

  it("picks the pick log, not the longest sheet", () => {
    const line = (r: number, cells: string[]) => `<row r="${r}">${cells.map((c) => `<c t="inlineStr"><is><t>${c}</t></is></c>`).join("")}</row>`;
    const notes = Array.from({ length: 9 }, (_, i) => line(i + 1, ["note", String(i)])).join("");
    const log = line(1, ["time", "picker", "location"]) + line(2, ["06:00", "Aziz", "A-1-1"]);
    expect(readTable(book({ Notes: notes, Log: log }), "a.xlsx").meta.sheet).toBe("Log");
    // Nothing to tell them apart but length
    const short = line(1, ["foo", "bar"]) + line(2, ["x", "y"]);
    expect(readTable(book({ A: short, B: short + line(3, ["x", "z"]) }), "a.xlsx").meta.sheet).toBe("B");
  });

  it("reads files written with an x: prefix and no cell references", () => {
    const bytes = zipSync({
      "xl/workbook.xml": strToU8(`<x:workbook ${S}><x:sheets><x:sheet name="S" sheetId="1" r:id="R1"/></x:sheets></x:workbook>`),
      "xl/_rels/workbook.xml.rels": strToU8('<Relationships><Relationship Target="/xl/worksheets/data.xml" Id="R1"/></Relationships>'),
      "xl/worksheets/data.xml": strToU8(`<x:worksheet xmlns:x="m"><x:sheetData><x:row><x:c t="inlineStr"><x:is><x:t>bin</x:t></x:is></x:c><x:c t="inlineStr"><x:is><x:t>qty</x:t></x:is></x:c></x:row><x:row><x:c t="inlineStr"><x:is><x:t>A-1</x:t></x:is></x:c><x:c><x:v>3</x:v></x:c></x:row></x:sheetData></x:worksheet>`),
    });
    expect(readTable(bytes, "a.xlsx").rows).toEqual([["A-1", "3"]]);
  });
});

describe("which row is the header", () => {
  const u8 = (t: string) => new TextEncoder().encode(t);
  it("a data row that spells two column names by chance does not replace a full header", () => {
    // Found by the random test: "Ts" is a time column in some systems and "raf" is Turkish for a rack.
    const t = readTable(u8("name a,name b,name c,name d\nx,y,z,w\n,Ts,raf,\nend,end,end,end\n"), "x.csv");
    expect(t.headers).toEqual(["name a", "name b", "name c", "name d"]);
    expect(t.rows.length).toBe(3);
  });
  it("a header with two known names under a narrower title row is still found", () => {
    const t = readTable(u8("Pick history;Site 4;2026\nZeit;Lagerplatz;foo;bar;baz\n2026-10-13 06:00:01;A-01-1;1;2;3\n2026-10-13 06:00:09;A-02-1;1;2;3\n"), "x.csv");
    expect(t.headers).toEqual(["Zeit", "Lagerplatz", "foo", "bar", "baz"]);
  });
});
