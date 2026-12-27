import { useEffect, useRef, useState } from "react";
import { fill, useT } from "../i18n";
import { useStore } from "../store";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { Plan } from "./parts";
import { useRoom } from "./stage";

/** Where each step of the count begins and ends on the bar, from how long they take on real logs. */
const PARTS = { routes: [0, 0.12], batching: [0.12, 0.3], slotting: [0.3, 0.88], combined: [0.88, 1] } as const;

/** Reading and counting. No spinner: the counts climb where the verdict will stand, over the floor as far as it is known. */
export function Working() {
  const { t } = useT();
  const { file, at } = useStore((s) => s.work);
  const counted = useStore((s) => s.counted);
  const cancel = useStore((s) => s.cancel);
  const preview = useStore((s) => s.preview);
  const line = !at ? (file ? fill(t.work.opening, { file }) : "") : at.stage === "reading" ? t.work.reading(at.done) : at.stage === "slotting" ? t.work.slotting(at.done) : at.done === 0 || at.total <= 1 ? t.work.start[at.stage] : t.work[at.stage](at.done, at.total);
  const counting = at !== null && at.stage !== "reading";
  let share = 0;
  if (counting) {
    const [from, to] = PARTS[at.stage];
    share = from + (to - from) * Math.min(1, at.done / Math.max(1, at.total));
  }
  const said = useSpoken(line, at?.stage ?? "");
  const box = useRef<HTMLDivElement>(null);
  const room = useRoom(box, 78);
  return (
    <main className="page-x pb-24 pt-4 sm:pt-6" aria-busy>
      {/* As tall as the verdict that takes its place, so the floor stays where it is. */}
      <div data-headline className="flex min-h-[221px] flex-col">
        <h1 className="verdict line-clamp-3 break-words pb-[0.14em]">{line}</h1>
        <p className="mt-3 text-base text-quiet">
          {t.work.here}
          {(file || counted) && (
            <Button variant="text" className="ml-3" onClick={cancel}>
              {t.ui.cancel}
            </Button>
          )}
        </p>
        <div className={cn("mt-auto h-[3px] w-full bg-ink/18", !counting && "invisible")} role="progressbar" aria-label={t.work.here} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
          <div className="h-full origin-left bg-ink transition-transform duration-150" style={{ transform: `scaleX(${share})` }} />
        </div>
      </div>
      <p className="sr-only" role="status">
        {said}
      </p>
      <div ref={box} className="mt-5">
        {room && preview && Object.keys(preview.floor.stops).length > 0 ? <Plan floor={preview.floor} maxHeight={room.maxHeight} className="w-full" /> : <div className="w-full bg-rack/40" style={{ height: room?.maxHeight ?? 420 }} aria-hidden />}
      </div>
    </main>
  );
}

/** The line for a screen reader: each new step at once, and within a step no more often than every six seconds. */
function useSpoken(line: string, stage: string) {
  const [said, setSaid] = useState(line);
  const last = useRef({ stage: "", at: 0 });
  useEffect(() => {
    const now = performance.now();
    if (stage === last.current.stage && now - last.current.at < 6000) return;
    last.current = { stage, at: now };
    setSaid(line);
  }, [line, stage]);
  return said;
}
