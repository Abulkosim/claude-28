import { useMemo, useState } from "react";
import type { Counted } from "../data";
import { useT } from "../i18n";
import { Button } from "../ui/button";
import { Table, Td, Th, Tr } from "../ui/table";
import { Section, useUnit } from "./parts";

const FIRST = 12;

export function Pickers({ counted }: { counted: Counted }) {
  const { t, f } = useT();
  const u = useUnit(counted);
  const [all, setAll] = useState(false);
  const rows = useMemo(() => [...counted.result.pickers].sort((a, b) => b.walked - b.best - (a.walked - a.best)), [counted]);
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
              <Td num className="max-sm:hidden">{u.q(p.walked).value}</Td>
              <Td num className="font-semibold">{u.q(p.walked - p.best).value}</Td>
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
