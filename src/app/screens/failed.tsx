import { useT } from "../i18n";
import { useStore } from "../store";
import { Button } from "../ui/button";

export function Failed() {
  const { t } = useT();
  const error = useStore((s) => s.error);
  const counted = useStore((s) => s.counted);
  const { setDialog, show, openSample } = useStore.getState();
  if (!error) return null;
  const counting = error.code === "count";
  return (
    <main className="page-x animate-appear pb-24 pt-6 sm:pt-7">
      <h1 className="verdict max-w-[18ch] text-balance">{error.code === "count" ? t.errors.countTitle : t.errors.title}</h1>
      <p className="mt-5 max-w-[56ch] text-lg">{error.code === "count" ? t.errors.count : t.errors[error.code]}</p>
      {error.file && <p className="mt-2 max-w-[56ch] break-words text-sm text-quiet">{error.file}</p>}
      <div className="mt-8 flex flex-wrap gap-2">
        {counting && error.file ? (
          <Button variant="primary" size="lg" onClick={() => show("check")}>
            {t.check.title}
          </Button>
        ) : (
          <Button variant="primary" size="lg" onClick={() => setDialog("open")}>
            {t.errors.another}
          </Button>
        )}
        {counted ? (
          <Button variant="ghost" size="lg" onClick={() => show("verdict")}>
            {counted.opened.sample ? t.errors.toSample : t.errors.toLast}
          </Button>
        ) : (
          <Button variant="ghost" size="lg" onClick={() => void openSample()}>
            {t.errors.toSample}
          </Button>
        )}
      </div>
    </main>
  );
}
