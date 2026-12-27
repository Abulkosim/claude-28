import { fill, useT } from "../i18n";
import { useStore } from "../store";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { Plan } from "./parts";

/** Reading and counting. No spinner: the counts climb where the verdict will stand, over the floor as far as it is known. */
export function Working() {
  const { t } = useT();
  const { file, at } = useStore((s) => s.work);
  const counted = useStore((s) => s.counted);
  const cancel = useStore((s) => s.cancel);
  const preview = useStore((s) => s.preview);
  const line = !at ? (file ? fill(t.work.opening, { file }) : "") : at.stage === "reading" ? t.work.reading(at.done) : at.stage === "slotting" ? t.work.slotting(at.done) : t.work[at.stage](at.done, at.total);
  // Swaps come when they come. A bar would promise an end nobody knows.
  const known = at !== null && at.total > 0 && at.stage !== "slotting";
  const share = known ? Math.min(1, at.done / at.total) : 0;
  return (
    <main className="page-x pb-24 pt-6 sm:pt-7" aria-busy>
      {/* As tall as the verdict that takes its place, so the floor stays where it is. */}
      <div className="min-h-[232px]">
        <h1 className="verdict line-clamp-3 break-words">{line}</h1>
        <p className="mt-4 text-base text-quiet">
          {t.work.here}
          {(file || counted) && (
            <Button variant="text" className="ml-3" onClick={cancel}>
              {t.ui.cancel}
            </Button>
          )}
        </p>
      </div>
      <div className={cn("h-[3px] w-full bg-ink/18", !known && "invisible")} role="progressbar" aria-label={line} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
        <div className="h-full origin-left bg-ink transition-transform duration-150" style={{ transform: `scaleX(${share})` }} />
      </div>
      {preview && Object.keys(preview.floor.stops).length > 0 ? (
        <Plan floor={preview.floor} className="mt-6 w-full" />
      ) : (
        <div className="mt-6 aspect-[2/1] w-full bg-rack/40" aria-hidden />
      )}
    </main>
  );
}
