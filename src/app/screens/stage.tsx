import { Pause, Play } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Floor, hasDates, useReplay, type Counted } from "../data";
import { sameDay, type Quantity } from "../format";
import { Rich, useT } from "../i18n";
import { useKeys } from "../keys";
import { NOTHING } from "../money";
import { pageTop } from "../scroll";
import { useStore } from "../store";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { Slider } from "../ui/slider";
import { Table, Td, Th, Tr } from "../ui/table";
import { Tooltip } from "../ui/tooltip";
import { crossName, Hold, Qty, useFloorLabels, useSizes } from "./parts";

const SECONDS = 20;
const RATES = [1, 2, 4];
/** The plan never gets lower than this, whatever the window. */
const LOWEST = 420;
const TALLEST = 860;
/** The list beside a plan that is too tall to fill the width. */
const GAP = 64;
const LIST = { least: 300, row: 36 };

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
  const nothing = result.metres.walked - result.metres.best < NOTHING;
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
  const full = chosen ? { walked: chosen.r.walked, best: chosen.r.best, wasted: chosen.r.walked - chosen.r.best } : { walked: result.metres.walked, best: result.metres.best, wasted: result.metres.walked - result.metres.best };
  const now = chosen ? full : shift.metresAt(replay.time);
  const unit = chosen ? "m" : "km";
  const q = (m: number) => f.metres(m, unit);
  const best = view === "best";

  const box = useRef<HTMLDivElement>(null);
  const below = useRef<HTMLDivElement>(null);
  const room = useRoom(box, below);
  const [plan, setPlan] = useState<{ width: number; height: number } | null>(null);
  const free = room?.maxHeight && room.width >= 900 ? room.width - widthOf(shift.layout, room.width, room.maxHeight) : 0;
  // Either the plan reaches the right margin or a list does.
  const list = free > 24;
  const width = room && list ? Math.min(room.width, room.width - GAP - LIST.least) : room?.width;

  const manyDays = hasDates(t0) && !sameDay(t0, t1);
  const clock = (ms: number) => (counted.noClock ? "" : manyDays ? f.dateTime(ms) : f.time(ms));
  const end = (ms: number) => (counted.noClock ? "" : manyDays ? f.date(ms) : f.time(ms));
  const progress = t1 > t0 ? (replay.time - t0) / (t1 - t0) : 1;
  const moving = replay.time > t0 && replay.time < t1;

  return (
    <section id="floor" className="mt-5" aria-label={t.check.floor}>
      <div ref={box} className="relative">
        <div style={{ width }}>
          {room && <Floor shift={shift} aisleNames={aisleNames} view={view} time={replay.time} selectedTour={trip} labels={labels} maxHeight={room.maxHeight} onSize={setPlan} className="w-full" />}
        </div>
        {list && plan && room && <Waste counted={counted} nothing={nothing} style={{ left: plan.width + GAP, width: room.width - plan.width - GAP }} height={plan.height} />}
      </div>

      <div ref={below}>
        <div className="mt-1.5 flex flex-wrap items-baseline gap-x-4 text-sm text-quiet max-sm:min-h-[42px]" aria-live="polite">
          {chosen ? (
            <>
              <p>
                <span className="font-medium text-ink">
                  <Rich text={t.trips.selected} parts={{ id: chosen.tour.id }} />
                </span>
                {f.list(["", chosen.tour.picker || t.pickers.unknown, ...(counted.noClock ? [] : [`${clock(chosen.tour.start)} – ${f.time(chosen.tour.end)}`]), t.trips.stopsCount(chosen.tour.picks.length)])}
                {f.stop}{f.gap}{best ? t.floor.legendTripBest : t.floor.legendTrip}
              </p>
              <Button variant="text" onClick={() => setTrip(null)}>
                {t.trips.clear}
              </Button>
            </>
          ) : (
            <p>{nothing ? t.floor.legendPlain : best ? t.floor.legendBest : t.floor.legend}</p>
          )}
        </div>

        <div id="replay" className="mt-1 flex flex-wrap items-center gap-x-3 sm:flex-nowrap sm:gap-x-4">
          <Tooltip text={replay.playing ? t.replay.pause : t.replay.play} keys={t.keys.space}>
            <Button variant="ghost" size="icon" className={cn("-ml-2.5 mt-2 transition-opacity", chosen && "opacity-45")} onClick={replay.toggle} aria-label={replay.playing ? t.replay.pause : t.replay.play}>
              {replay.playing ? <Pause fill="currentColor" strokeWidth={0} /> : <Play fill="currentColor" strokeWidth={0} />}
            </Button>
          </Tooltip>
          <span className="mt-2 shrink-0 text-sm text-quiet">{end(t0)}</span>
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
          <span className="mt-2 shrink-0 text-sm text-quiet">{end(t1)}</span>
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
            {!(nothing && !chosen) && <Counter label={best ? t.counter.saved : t.counter.wasted} now={q(now.wasted)} full={q(full.wasted)} sign={best ? "−" : undefined} waste={!best && full.wasted >= NOTHING} />}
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
      {opened.sample && <p className="mt-1 text-sm text-quiet sm:hidden">{t.verdict.what}</p>}
    </section>
  );
}

/** How wide the plan comes out in a box, near enough to know whether a list fits beside it. */
function widthOf(l: Counted["shift"]["layout"], width: number, maxHeight: number) {
  const across = l.aisles * l.aislePitch;
  const depth = l.crossAisles[l.crossAisles.length - 1] - l.crossAisles[0] + l.crossAisleWidth;
  const upright = Math.min(width / across, (maxHeight - 48) / depth);
  const turned = Math.min((width - 70) / depth, maxHeight / across);
  return turned > upright * 1.5 ? turned * depth + 70 : upright * across;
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

/** The walkways with the most red, worst first. With nothing to save, the ones with the most walking. */
function Waste({ counted: { shift, aisleNames }, nothing, style, height }: { counted: Counted; nothing: boolean; style: { left: number; width: number }; height: number }) {
  const { t, f } = useT();
  const places = [
    ...shift.crossMetres.extra.map((wasted, i) => ({ name: crossName(t, i, shift.layout.crossAisles.length), walked: shift.crossMetres.walked[i], wasted })),
    ...shift.aisleMetres.extra.map((wasted, i) => ({ name: `${t.floor.aisle} ${aisleNames[i]}`, walked: shift.aisleMetres.walked[i], wasted })),
  ];
  const by = nothing ? "walked" : "wasted";
  const fit = Math.max(3, Math.min(10, Math.floor((height - 28 - 36) / LIST.row)));
  const worst = places.sort((a, b) => b[by] - a[by]).slice(0, fit);
  const both = !nothing && style.width >= 360;
  return (
    <div className="absolute top-0" style={style}>
      <h2 className="condensed text-lg">{nothing ? t.floor.whereWalked : t.floor.where}</h2>
      <Table>
        <thead>
          <tr className="border-b border-rule">
            <Th className="h-9">{t.floor.place}</Th>
            {(both || nothing) && (
              <Th num className="h-9">
                {f.inUnit(t.trips.walked, f.units.km)}
              </Th>
            )}
            {!nothing && (
              <Th num className="h-9">
                {f.inUnit(t.trips.wasted, f.units.km)}
              </Th>
            )}
          </tr>
        </thead>
        <tbody>
          {worst.map((p) => (
            <Tr key={p.name} className="last:border-b-0">
              <Td className="h-9">
                <span className="line-clamp-1 break-all">{p.name}</span>
              </Td>
              {(both || nothing) && (
                <Td num className={cn("h-9", !nothing && "text-quiet")}>
                  {f.metres(p.walked, "km").value}
                </Td>
              )}
              {!nothing && (
                <Td num className="h-9 font-medium">
                  {f.metres(p.wasted, "km").value}
                </Td>
              )}
            </Tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
