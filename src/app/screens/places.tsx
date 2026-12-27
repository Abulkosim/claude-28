import { useMemo } from "react";
import type { Counted } from "../data";
import { useT } from "../i18n";
import { NOTHING, worst } from "../money";
import { legsOf } from "../trip";
import { cn } from "../ui/cn";
import { Table, Td, Th, Tr } from "../ui/table";
import { crossName, useUnit } from "./parts";

const MOST = 5;

/** The five walkways with the most red, and one row for the rest, so the column adds up to the headline. With nothing to save, the ones with the most walking. */
export function Places({ counted, both, dense }: { counted: Counted; both: boolean; dense?: boolean }) {
  const { t, f } = useT();
  const u = useUnit(counted);
  const { shift, aisleNames, result } = counted;
  const nothing = result.metres.walked - result.metres.best < NOTHING;
  const { top, rest } = useMemo(() => {
    const cross = shift.layout.crossAisles.length;
    const places = [
      ...shift.crossMetres.extra.map((wasted, i) => ({ name: crossName(t, i, cross), walked: shift.crossMetres.walked[i], wasted, across: true })),
      ...shift.aisleMetres.extra.map((wasted, i) => ({ name: t.floor.aisleNamed(aisleNames[i]), walked: shift.aisleMetres.walked[i], wasted })),
    ];
    return worst(places, nothing ? "walked" : "wasted", MOST, u.grain);
  }, [t, shift, aisleNames, nothing, u.grain]);
  const rows = [...top, ...(rest ? [{ ...rest, name: rest.aisles ? t.floor.otherAisles(rest.count) : t.floor.otherPlaces(rest.count) }] : [])];
  const cell = dense ? "h-auto py-[2.5px] print:py-[1.5px]" : "h-9";
  const showWalked = both || nothing;
  return (
    <>
      <h2 className={cn("condensed", dense ? "text-sm" : "text-lg")}>{nothing ? t.floor.whereWalked : t.floor.where}</h2>
      <Table className={dense ? "text-[length:inherit] leading-[inherit]" : undefined}>
        <thead>
          <tr className="border-b border-rule">
            <Th className={cn(cell, dense && "text-[length:inherit]")}>{t.floor.place}</Th>
            {showWalked && (
              <Th num className={cn(cell, dense && "text-[length:inherit]")}>
                {f.inUnit(t.trips.walked, u.name)}
              </Th>
            )}
            {!nothing && (
              <Th num className={cn(cell, dense && "text-[length:inherit]")}>
                {f.inUnit(t.trips.wasted, u.name)}
              </Th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((p, i) => {
            const last = rest !== null && i === rows.length - 1;
            return (
              <Tr key={p.name} className="last:border-b-0">
                <Td className={cn(cell, last && "text-quiet")}>
                  <span className="line-clamp-1 break-all">{p.name}</span>
                </Td>
                {showWalked && (
                  <Td num className={cn(cell, (!nothing || last) && "text-quiet")}>
                    {u.q(p.walked).value}
                  </Td>
                )}
                {!nothing && (
                  <Td num className={cn(cell, last ? "text-quiet" : "font-medium")}>
                    {u.q(p.wasted).value}
                  </Td>
                )}
              </Tr>
            );
          })}
        </tbody>
      </Table>
    </>
  );
}

/** One trip, stop by stop, in the order it was scanned. */
export function TripStops({ counted, trip }: { counted: Counted; trip: number }) {
  const { t, f } = useT();
  const { shift, input } = counted;
  const legs = useMemo(() => legsOf(shift, trip), [shift, trip]);
  const picks = input.tours[trip].picks;
  const head = "sticky top-0 z-10 h-9 bg-floor shadow-[inset_0_-1px_var(--rule)]";
  return (
    <>
      <h2 className="condensed text-lg">{t.trips.byStop}</h2>
      <div className="min-h-0 overflow-y-auto overscroll-contain pr-3" tabIndex={0} role="group" aria-label={t.trips.byStop}>
        <Table>
          <thead>
            <tr>
              <Th className={head}>
                <span className="sr-only">{t.trips.stops}</span>
              </Th>
              <Th className={head}>{t.trips.location}</Th>
              <Th num className={head}>
                {f.inUnit(t.trips.fromLast, f.units.m)}
              </Th>
              <Th num className={head}>
                {f.inUnit(t.trips.wasted, f.units.m)}
              </Th>
            </tr>
          </thead>
          <tbody>
            {legs.map((l, i) => {
              const wasted = Math.round(l.wasted) > 0;
              return (
                <Tr key={i} className="last:border-b-0">
                  <Td className="h-9 text-quiet">{i < picks.length && f.int(i + 1)}</Td>
                  <Td className={cn("h-9", wasted && "font-medium")}>
                    <span className="line-clamp-1 break-all">{i < picks.length ? input.picks[picks[i]].loc : t.trips.toDoor}</span>
                  </Td>
                  <Td num className="h-9">
                    {f.metres(l.walked, "m").value}
                  </Td>
                  <Td num className="h-9 font-semibold">
                    {wasted && f.metres(l.wasted, "m").value}
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      </div>
    </>
  );
}
