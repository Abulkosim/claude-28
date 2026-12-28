import { Pause, Play } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Floor, hasDates, useReplay, type Counted } from "../data";
import { sameDay, withinLog, type Quantity } from "../format";
import { Rich, useT } from "../i18n";
import { useKeys } from "../keys";
import { isNothing, shown as asShown } from "../money";
import { pageTop } from "../scroll";
import { useStore, type View } from "../store";
import { tripTotals } from "../trip";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { Slider } from "../ui/slider";
import { Segmented } from "../ui/toggle-group";
import { Tooltip } from "../ui/tooltip";
import { Hold, Qty, useFloorLabels, useSizes, useUnit } from "./parts";
import { Places, TripStops } from "./places";

const SECONDS = 20;
const RATES = [1, 2, 4];
/** The plan never gets lower than this, whatever the window. */
const LOWEST = 420;
const TALLEST = 1000;
/** The table beside the plan never gets narrower than this. */
const GAP = 56;
const LIST = 320;
/** From this width on the plan shares the row with a table. */
const SHARED = 900;
/** A plan lower than the table beside it leaves room under itself, so what the colours mean goes there. */
const FLAT = 330;
/** The stops of a trip scroll inside this height at least. */
const STOPS = 340;

/** The first replay of the sample is the only motion nobody asked for, and it happens once. */
let shown = false;

/** Room for the plan: what the window has left between the headline and the replay bar. Set before the first paint. */
export function useRoom(box: RefObject<HTMLElement | null>, below: number | RefObject<HTMLElement | null>) {
  const [room, setRoom] = useState<{ width: number; maxHeight?: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => {
      const width = el.clientWidth;
      const under = typeof below === "number" ? below : (below.current?.offsetHeight ?? 0);
      // A phone turns the plan and scrolls past it.
      const maxHeight = innerWidth < 640 ? undefined : Math.round(Math.min(TALLEST, Math.max(LOWEST, document.documentElement.clientHeight - pageTop(el) - under - 16)));
      setRoom((r) => (r && r.width === width && r.maxHeight === maxHeight ? r : { width, maxHeight }));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el.parentElement!);
    const headline = document.querySelector("[data-headline]");
    if (headline) watch.observe(headline);
    addEventListener("resize", measure);
    return () => {
      watch.disconnect();
      removeEventListener("resize", measure);
    };
  }, [box, below]);
  return room;
}

/** The floor, what its colours mean, and the replay. */
export function Stage({ counted }: { counted: Counted }) {
  const { t, f } = useT();
  const { shift, input, result, aisleNames, opened } = counted;
  const trip = useStore((s) => s.trip);
  const nothing = isNothing(result.metres);
  const wanted = useStore((s) => s.view);
  // With nothing to save the two views are the same drawing, so there is no switch.
  const view = nothing && trip === null ? "walked" : wanted;
  const { setView, setTrip, recheck } = useStore.getState();
  const [autoplay] = useState(() => opened.sample && !shown);
  useEffect(() => {
    shown = true;
  }, []);
  const replay = useReplay(shift, { seconds: SECONDS, autoplay });
  const labels = useFloorLabels(shift.layout.crossAisles.length);
  const sizes = useSizes(counted);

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
    ...(nothing ? {} : { b: () => setView(view === "walked" ? "best" : "walked") }),
  });

  const chosen = trip === null ? null : { tour: input.tours[trip], r: result.tours[trip] };
  const u = useUnit(counted);
  // Trips are in whole metres. At the end of the replay the counters are the headline's own numbers, not another sum of the same steps.
  const all = chosen ? chosen.r : result.metres;
  const full = trip === null ? asShown(all, u.grain) : tripTotals(result)[trip];
  const now = chosen || replay.time >= t1 ? full : asShown(shift.metresAt(replay.time), u.grain);
  const q = (m: number) => (chosen ? f.metres(m, "m") : u.q(m));
  const best = view === "best";

  const box = useRef<HTMLDivElement>(null);
  const below = useRef<HTMLDivElement>(null);
  const room = useRoom(box, below);
  const [plan, setPlan] = useState<{ width: number; height: number } | null>(null);
  const list = room !== null && room.width >= SHARED;
  const width = room && list ? room.width - GAP - LIST : room?.width;
  const flat = list && plan !== null && plan.height < FLAT;

  // The replay leaves the door before the first pick, but the log has no such moment.
  const { spanStart: first, spanEnd: last } = result.counts;
  const manyDays = hasDates(first) && !sameDay(first, last);
  const clock = (ms: number) => (counted.noClock ? "" : manyDays ? f.dateTime(withinLog(ms, first, last)) : f.time(withinLog(ms, first, last)));
  const end = (ms: number) => (counted.noClock ? "" : manyDays ? f.date(ms, new Date(first).getUTCFullYear() !== new Date(last).getUTCFullYear()) : f.time(ms));
  const progress = t1 > t0 ? (replay.time - t0) / (t1 - t0) : 1;
  const moving = replay.time > t0 && replay.time < t1;

  // Beside the plan where there is a table, so that the plan gets its height. Under it on a narrow window.
  const about = (
    <div className="flex flex-wrap items-baseline gap-x-4 text-sm text-quiet" aria-live="polite">
      {chosen ? (
        <>
          <p>
            <span className="font-medium text-ink">
              <Rich text={t.trips.selected} parts={{ id: chosen.tour.id }} />
            </span>
            {f.list(["", chosen.tour.picker || t.pickers.unknown, ...(counted.noClock ? [] : [`${clock(chosen.tour.start)} – ${f.time(chosen.tour.end)}`]), t.trips.stopsCount(chosen.tour.picks.length)])}
            {f.stop}
            {f.gap}
            {best ? t.floor.legendTripBest : t.floor.legendTrip}
          </p>
          <Button variant="text" onClick={() => setTrip(null)}>
            {t.trips.clear}
          </Button>
        </>
      ) : (
        <p>{nothing ? t.floor.legendPlain : best ? t.floor.legendBest : t.floor.legend}</p>
      )}
    </div>
  );

  return (
    <section id="floor" className="mt-5" aria-label={t.check.floor}>
      {!(nothing && trip === null) && (
        <Segmented<View>
          large
          label={t.view.label}
          value={view}
          onChange={setView}
          className="mb-3"
          options={[
            { value: "walked", label: t.view.walked },
            { value: "best", label: t.view.best },
          ]}
        />
      )}
      {/* Both stand in the one cell of the grid, so it is as high as the higher of the two. The plan keeps its own width inside the left part. */}
      <div ref={box} className="grid grid-cols-[minmax(0,1fr)]">
        <div className="col-start-1 row-start-1" style={{ width }}>
          {room && <Floor shift={shift} aisleNames={aisleNames} view={view} time={replay.time} selectedTour={trip} labels={labels} maxHeight={room.maxHeight} onSize={setPlan} className="w-full" />}
          {flat && (
            <div className="mt-3" style={{ width: plan.width }}>
              {about}
            </div>
          )}
        </div>
        {list && plan && room && (
          <div
            className="col-start-1 row-start-1 flex flex-col justify-between gap-4 self-start"
            style={{ marginLeft: plan.width + GAP, minHeight: flat ? undefined : plan.height, height: trip === null ? undefined : flat ? STOPS : plan.height }}
          >
            {trip !== null && !flat && about}
            <div className={cn("flex min-h-0 flex-col", trip !== null && "grow")}>
              {trip === null ? <Places counted={counted} view={view} both={room.width - plan.width - GAP >= 340} /> : <TripStops key={`${trip} ${view}`} counted={counted} trip={trip} view={view} />}
            </div>
            {trip === null && !flat && about}
          </div>
        )}
      </div>

      <div ref={below}>
        {room && !list && <div className="mt-1.5 max-sm:min-h-[42px]">{about}</div>}

        <div id="replay" className="mt-1 flex flex-wrap items-center gap-x-3 sm:flex-nowrap sm:gap-x-4">
          <Tooltip text={replay.playing ? t.replay.pause : t.replay.play} keys={t.keys.space}>
            <Button variant="ghost" size="icon" className={cn("-ml-2.5 mt-2 transition-opacity", chosen && "opacity-45")} onClick={replay.toggle} aria-label={replay.playing ? t.replay.pause : t.replay.play}>
              {replay.playing ? <Pause fill="currentColor" strokeWidth={0} /> : <Play fill="currentColor" strokeWidth={0} />}
            </Button>
          </Tooltip>
          <span className="mt-2 shrink-0 text-sm text-quiet">{end(first)}</span>
          <div className={cn("relative min-w-0 grow pt-2 transition-opacity duration-150", chosen && "opacity-45")}>
            {/* The time goes along with the handle, and hangs over its left or right side so it never leaves the track. */}
            {moving && (
              <span aria-hidden className="absolute -top-0.5 whitespace-nowrap text-xs font-medium" style={{ left: `${progress * 100}%`, transform: `translateX(${-progress * 100}%)` }}>
                {clock(replay.time)}
              </span>
            )}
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
          </div>
          <span className="mt-2 shrink-0 text-sm text-quiet">{end(last)}</span>
          <button
            type="button"
            aria-label={f.pair(t.replay.speed, `${replay.rate}×`)}
            title={t.replay.speed}
            onClick={() => replay.setRate(RATES[(RATES.indexOf(replay.rate) + 1) % RATES.length])}
            className="mt-2 h-10 min-w-9 shrink-0 text-sm text-quiet transition-colors duration-150 hover:text-ink pointer-coarse:min-w-11"
          >
            {replay.rate}×
          </button>
          <dl className="flex shrink-0 gap-x-7 max-sm:order-first max-sm:w-full sm:ml-2">
            <Counter label={best ? t.counter.best : t.counter.walked} now={q(best ? now.best : now.walked)} full={q(full.walked)} />
            {!(nothing && !chosen) && <Counter label={best ? t.counter.saved : t.counter.wasted} now={q(now.wasted)} full={q(full.wasted)} sign={best ? "−" : undefined} waste={!best && !isNothing(all)} />}
          </dl>
        </div>
      </div>

      <p className="mt-2 text-sm text-quiet">
        {sizes}
        {f.gap}
        <Button variant="text" className="inline font-normal" onClick={() => void recheck()}>
          {t.sizes.change}
        </Button>
      </p>
    </section>
  );
}

function Counter({ label, now, full, sign, waste }: { label: string; now: Quantity; full: Quantity; sign?: string; waste?: boolean }) {
  return (
    <div className="flex items-baseline gap-x-2">
      <dt className="text-sm text-quiet">{label}</dt>
      <dd className={cn("condensed text-xl", waste && "text-waste")}>
        <Hold widest={<Qty q={full} sign={sign} />}>
          <Qty q={now} sign={sign} />
        </Hold>
      </dd>
    </div>
  );
}
