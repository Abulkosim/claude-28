import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Floor, hasDates, useReplay, type Counted } from "../data";
import { sameDay, type Quantity } from "../format";
import { Rich, useT } from "../i18n";
import { useKeys } from "../keys";
import { NOTHING } from "../money";
import { useStore, type View } from "../store";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { Slider } from "../ui/slider";
import { Table, Td, Th, Tr } from "../ui/table";
import { Segmented } from "../ui/toggle-group";
import { Tooltip } from "../ui/tooltip";
import { crossName, Hold, Qty, useFloorLabels } from "./parts";

const SECONDS = 20;
/** Height of the plan itself when the drawing gets less than 640 px across: then counters, floor and replay share one screen. */
const PLAN_HEIGHT = 572;
const RATES = ["1", "2", "4"] as const;

/** The first replay of the sample is the only motion nobody asked for, and it happens once. */
let shown = false;

/** Counters, floor, replay. The part of the page that is the floor. */
export function Stage({ counted }: { counted: Counted }) {
  const { t, f } = useT();
  const { shift, input, result, aisleNames, opened } = counted;
  const view = useStore((s) => s.view);
  const trip = useStore((s) => s.trip);
  const { setView, setTrip } = useStore.getState();
  const [autoplay] = useState(() => opened.sample && !shown);
  useEffect(() => {
    shown = true;
  }, []);
  const replay = useReplay(shift, { seconds: SECONDS, autoplay });
  const labels = useFloorLabels(shift.layout.crossAisles.length);

  const [t0, t1] = shift.span;
  const step = (t1 - t0) / 100;
  useKeys({
    " ": replay.toggle,
    ArrowLeft: () => {
      replay.pause();
      replay.seek(replay.time - step);
    },
    ArrowRight: () => {
      replay.pause();
      replay.seek(replay.time + step);
    },
    b: () => setView(view === "walked" ? "best" : "walked"),
  });

  const chosen = trip === null ? null : { tour: input.tours[trip], r: result.tours[trip] };
  const full = chosen ? { walked: chosen.r.walked, best: chosen.r.best, wasted: chosen.r.walked - chosen.r.best } : { walked: result.metres.walked, best: result.metres.best, wasted: result.metres.walked - result.metres.best };
  const now = chosen ? full : shift.metresAt(replay.time);
  const unit = chosen ? "m" : "km";
  const q = (m: number) => f.metres(m, unit);
  const best = view === "best";

  // A building with few aisles is drawn tall, and leaves room beside it on a wide screen.
  const { layout } = shift;
  const ratio = (layout.aisles * layout.aislePitch) / (layout.crossAisles[layout.crossAisles.length - 1] - layout.crossAisles[0] + layout.crossAisleWidth);
  const narrow = ratio > 0.72 && ratio < 1.05 && result.metres.walked - result.metres.best >= NOTHING;

  const manyDays = hasDates(t0) && !sameDay(t0, t1);
  const clock = (ms: number) => (manyDays ? f.dateTime(ms) : f.time(ms));
  // Widest date and time there is, so the slider never shifts.
  const widest = useRef("");
  if (!widest.current || manyDays) widest.current = clock(t1).length > clock(t0).length ? clock(t1) : clock(t0);

  return (
    <section id="floor" className="mt-8 scroll-mt-4" aria-label={t.check.floor}>
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4 sm:items-center">
        <dl className="flex gap-x-8 sm:gap-x-14">
          <Counter label={best ? t.counter.best : t.counter.walked} now={q(best ? now.best : now.walked)} full={q(full.walked)} />
          <Counter label={best ? t.counter.saved : t.counter.wasted} now={q(now.wasted)} full={q(full.wasted)} sign={best ? "−" : undefined} waste={!best && full.wasted >= NOTHING} />
        </dl>
        <Segmented<View>
          label={t.view.label}
          value={view}
          onChange={setView}
          options={[
            { value: "walked", label: t.view.walked },
            { value: "best", label: t.view.best },
          ]}
        />
      </div>

      <div className="mt-2 flex min-h-[42px] flex-wrap items-end gap-x-4 text-sm text-quiet sm:min-h-[21px]" aria-live="polite">
        {chosen ? (
          <>
            <p>
              <span className="font-medium text-ink">
                <Rich text={t.trips.selected} parts={{ id: chosen.tour.id }} />
              </span>
              , {chosen.tour.picker || t.pickers.unknown}, {clock(chosen.tour.start)} – {f.time(chosen.tour.end)}, {t.trips.stopsCount(chosen.tour.picks.length)}. {t.floor.legendTrip}
            </p>
            <Button variant="text" onClick={() => setTrip(null)}>
              {t.trips.clear}
            </Button>
          </>
        ) : (
          <p>{best ? t.floor.legendBest : t.floor.legend}</p>
        )}
      </div>

      <div className={cn(narrow && "xl:grid xl:gap-x-16")} style={narrow ? { gridTemplateColumns: `${Math.round(ratio * PLAN_HEIGHT)}px minmax(0, 1fr)` } : undefined}>
        <Floor
          shift={shift}
          aisleNames={aisleNames}
          view={view}
          time={replay.time}
          selectedTour={trip}
          labels={labels}
          className="mt-3 w-full"
        />
        {narrow && <Waste counted={counted} />}
      </div>

      <div className={cn("mt-2 flex items-center gap-x-3 transition-opacity duration-150 sm:gap-x-4", chosen && "opacity-45")}>
        <Tooltip text={replay.playing ? t.replay.pause : t.replay.play} keys={t.keys.space}>
          <Button variant="ghost" size="icon" className="-ml-2.5" onClick={replay.toggle} aria-label={replay.playing ? t.replay.pause : t.replay.play}>
            {replay.playing ? <Pause fill="currentColor" strokeWidth={0} /> : <Play fill="currentColor" strokeWidth={0} />}
          </Button>
        </Tooltip>
        <Hold widest={widest.current} className="shrink-0 text-sm font-medium">
          {clock(replay.time)}
        </Hold>
        <Slider
          label={t.replay.position}
          text={clock(replay.time)}
          value={replay.time}
          min={t0}
          max={t1}
          step={Math.max(1000, Math.round((t1 - t0) / 2000))}
          onChange={(v) => {
            replay.pause();
            replay.seek(v);
          }}
        />
        <span className="shrink-0 text-sm text-quiet max-sm:hidden">{clock(t1)}</span>
        <Segmented label={t.replay.speed} value={String(replay.rate) as (typeof RATES)[number]} onChange={(v) => replay.setRate(Number(v))} options={RATES.map((v) => ({ value: v, label: `${v}×` }))} className="shrink-0 max-sm:hidden" />
      </div>
    </section>
  );
}

function Counter({ label, now, full, sign, waste }: { label: string; now: Quantity; full: Quantity; sign?: string; waste?: boolean }) {
  return (
    <div className="flex flex-col-reverse sm:flex-row sm:items-baseline sm:gap-x-2.5">
      <dt className="text-sm text-quiet">{label}</dt>
      <dd className={cn("condensed text-xl sm:text-2xl", waste && "text-waste")}>
        <Hold widest={<Qty q={full} sign={sign} />}>
          <Qty q={now} sign={sign} />
        </Hold>
      </dd>
    </div>
  );
}


/** The walkways with the most red, worst first. */
function Waste({ counted: { shift, aisleNames } }: { counted: Counted }) {
  const { t, f } = useT();
  const places = [
    ...shift.crossMetres.extra.map((wasted, i) => ({ name: crossName(t, i, shift.layout.crossAisles.length), walked: shift.crossMetres.walked[i], wasted })),
    ...shift.aisleMetres.extra.map((wasted, i) => ({ name: `${t.floor.aisle} ${aisleNames[i]}`, walked: shift.aisleMetres.walked[i], wasted })),
  ];
  const worst = places.sort((a, b) => b.wasted - a.wasted).slice(0, 10);
  return (
    <div className="mt-9 max-w-[520px] max-xl:hidden">
      <h2 className="condensed text-lg">{t.floor.where}</h2>
      <Table className="mt-2">
        <thead>
          <tr className="border-b border-rule">
            <Th>{t.floor.place}</Th>
            <Th num>{t.trips.walked}</Th>
            <Th num>{t.trips.wasted}</Th>
          </tr>
        </thead>
        <tbody>
          {worst.map((p) => (
            <Tr key={p.name}>
              <Td>{p.name}</Td>
              <Td num className="text-quiet">
                {f.metres(p.walked, "km").text}
              </Td>
              <Td num className="font-medium">
                {f.metres(p.wasted, "km").text}
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
