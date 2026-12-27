import { useEffect, useState } from "react";
import { useT } from "../i18n";
import { useStore } from "../store";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";

/** Straight to the file picker of the system. */
export const pickFile = () => document.getElementById("file")?.click();

const take = (files: FileList | undefined | null) => {
  if (files?.[0]) void useStore.getState().openFile(files[0], files.length > 1);
};

export function OpenDialog() {
  const { t } = useT();
  const open = useStore((s) => s.dialog === "open");
  const sample = useStore((s) => s.counted?.opened.sample && s.screen === "verdict");
  const { setDialog, openSample } = useStore.getState();
  return (
    <>
      <Dialog open={open} onOpenChange={(o) => setDialog(o ? "open" : null)} title={t.open.title} description={t.verdict.what} closeLabel={t.ui.close}>
        <p className="mt-3 max-w-[52ch] text-base text-quiet">{t.open.needs}</p>
        <p className="mt-5 text-base font-medium">{t.open.privacy}</p>
        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button data-start variant="primary" size="lg" onClick={pickFile}>
            {t.open.choose}
          </Button>
          <span className="text-sm text-quiet pointer-coarse:hidden">{t.open.drop}</span>
        </div>
        <p className="mt-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-3 text-sm text-quiet">
          {t.open.formats}
          {!sample && (
            <Button variant="text" className="font-normal" onClick={() => void openSample()}>
              {t.open.sample}
            </Button>
          )}
        </p>
      </Dialog>
      {/* Every type is allowed on purpose: a PDF gets an answer that helps, not a greyed-out file. */}
      <input
        id="file"
        type="file"
        hidden
        aria-label={t.open.choose}
        onChange={(e) => {
          take(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  );
}

/** A file can be dropped anywhere, on any screen. */
export function DropAnywhere() {
  const { t } = useT();
  const [over, setOver] = useState(false);
  useEffect(() => {
    const hasFile = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
    const drag = (e: DragEvent) => {
      if (!hasFile(e)) return;
      e.preventDefault();
      setOver(true);
    };
    const leave = (e: DragEvent) => e.relatedTarget === null && setOver(false);
    const drop = (e: DragEvent) => {
      if (!hasFile(e)) return;
      e.preventDefault();
      setOver(false);
      take(e.dataTransfer?.files);
    };
    addEventListener("dragenter", drag);
    addEventListener("dragover", drag);
    addEventListener("dragleave", leave);
    addEventListener("drop", drop);
    return () => {
      removeEventListener("dragenter", drag);
      removeEventListener("dragover", drag);
      removeEventListener("dragleave", leave);
      removeEventListener("drop", drop);
    };
  }, []);
  if (!over) return null;
  return (
    <div className="page-x pointer-events-none fixed inset-0 z-[60] flex animate-appear flex-col justify-center bg-floor outline-2 -outline-offset-[14px] outline-ink">
      <p className="verdict">{t.open.dropHere}</p>
      <p className="mt-5 text-lg text-quiet">{t.open.privacy}</p>
    </div>
  );
}
