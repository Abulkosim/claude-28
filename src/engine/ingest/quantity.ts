const SHAPE = /^([+-]?)(\d[\d\s.,'’]*)/u;

/**
 * Quantities as people write them: "3", "1,5", "1 200", "1.200,50", "4 pcs".
 * "1,000" is one or a thousand depending on the system, so the whole column
 * decides: when every value has three digits after the mark (as 1C prints),
 * it is a decimal mark; next to plain "5" and "12" it groups thousands.
 * NaN for text that has no number, and for "" too.
 */
export function parseQuantities(values: string[]): number[] {
  const votes = { ",": { dec: 0, three: 0 }, ".": { dec: 0, three: 0 } };
  let plain = 0;
  for (const v of values) {
    const s = SHAPE.exec(v.trim())?.[2].trim();
    if (!s) continue;
    const comma = s.lastIndexOf(",");
    const dot = s.lastIndexOf(".");
    if (comma < 0 && dot < 0) plain++;
    else if (comma >= 0 && dot >= 0) votes[comma > dot ? "," : "."].dec++;
    else {
      const mark = comma >= 0 ? "," : ".";
      if (/^\d{1,3}(?:[.,]\d{3})+$/.test(s) && !/^0/.test(s)) {
        if (s.indexOf(mark) === s.lastIndexOf(mark)) votes[mark].three++;
      } else votes[mark].dec++;
    }
  }
  const decimal = (mark: "," | ".") => votes[mark].dec > 0 || (votes[mark].three > 0 && plain === 0);
  const commaDecimal = decimal(",");
  const dotDecimal = decimal(".");

  return values.map((v) => {
    const m = SHAPE.exec(v.trim());
    if (!m) return NaN;
    let s = m[2].replace(/[\s'’]/g, "").replace(/[.,]+$/, "");
    const comma = s.lastIndexOf(",");
    const dot = s.lastIndexOf(".");
    if (comma >= 0 && dot >= 0) s = comma > dot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
    else if (comma >= 0) s = commaDecimal && comma === s.indexOf(",") ? s.replace(",", ".") : s.replace(/,/g, "");
    else if (dot >= 0 && !(dotDecimal && dot === s.indexOf("."))) s = s.replace(/\./g, "");
    return (m[1] === "-" ? -1 : 1) * Number(s);
  });
}
