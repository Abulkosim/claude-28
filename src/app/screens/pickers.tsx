import { useMemo, useState } from "react";
import type { Counted } from "../data";
import { useT } from "../i18n";
import { split } from "../money";
import { Button } from "../ui/button";
import { Table, Td, Th, Tr } from "../ui/table";
import { Section, useUnit } from "./parts";

const FIRST = 12;

export function Pickers({ counted }: { counted: Counted }) {
  const { t, f } = useT();
  const u = useUnit(counted);
  const [all, setAll] = useState(false);
  const rows = useMemo(() => {
    const { pickers, metres: m } = counted.result;
    const sorted = [...pickers].sort((a, b) => b.walked - b.best - (a.walked - a.best));
    const walked = split(sorted.map((p) => p.walked), m.walked, u.grain);
    const wasted = split(sorted.map((p) => p.walked - p.best), m.walked - m.best, u.grain);
    return sorted.map((p, i) => ({ ...p, shown: { walked: walked[i], wasted: wasted[i] } }));
  }, [counted, u.grain]);
  const shareOf = (p: (typeof rows)[number]) => (p.walked > 0 ? (p.walked - p.best) / p.walked : 0);
  // One precision for the column: tenths when every share is small.
  const decimals = rows.every((p) => shareOf(p) < 0.0995) ? 1 : 0;
  const shown = all ? rows : rows.slice(0, FIRST);
  return (
    <Section title={t.pickers.title} note={t.pickers.note}>
      <Table className="mt-4">
        <thead>
          <Tr>
            <Th>{t.trips.picker}</Th>
            <Th num className="max-sm:hidden">{t.pickers.trips}</Th>
            <Th num className="max-md:hidden">{t.pickers.picks}</Th>
            <Th num className="max-sm:hidden">{f.inUnit(t.trips.walked, u.name)}</Th>
            <Th num>{f.inUnit(t.trips.wasted, u.name)}</Th>
            <Th num>{t.pickers.share}</Th>
          </Tr>
        </thead>
        <tbody>
          {shown.map((p) => (
            <Tr key={p.picker}>
              <Td className="font-medium">
                <span className="line-clamp-1 break-all">{p.picker || t.pickers.unknown}</span>
              </Td>
              <Td num className="text-quiet max-sm:hidden">{f.int(p.tours)}</Td>
              <Td num className="text-quiet max-md:hidden">{f.int(p.picks)}</Td>
              <Td num className="max-sm:hidden">{u.q(p.shown.walked).value}</Td>
              <Td num className="font-semibold">{u.q(p.shown.wasted).value}</Td>
              <Td num>{f.share(shareOf(p), decimals)}</Td>
            </Tr>
          ))}
        </tbody>
      </Table>
      {!all && rows.length > FIRST && (
        <Button className="mt-4" onClick={() => setAll(true)}>
          {t.pickers.more(rows.length - FIRST)}
        </Button>
      )}
    </Section>
  );
}
