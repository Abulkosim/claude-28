import { useT } from "../i18n";
import { useStore } from "../store";
import { Button } from "../ui/button";
import { Table, Td, Th, Tr } from "../ui/table";
import { pickFile } from "./open";

export function Failed() {
  const { t } = useT();
  const error = useStore((s) => s.error);
  const counted = useStore((s) => s.counted);
  const { show, openSample } = useStore.getState();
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
          <Button variant="primary" size="lg" onClick={pickFile}>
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
      {!counting && <Example />}
    </main>
  );
}

const ROWS = [
  ["2026-10-13 08:01:22", "C-14-2", "Aziz", "10482"],
  ["2026-10-13 08:01:57", "C-09-1", "Aziz", "10482"],
  ["2026-10-13 08:02:40", "F-21-3", "Lena", "10483"],
];

/** What we were hoping for. */
function Example() {
  const { t } = useT();
  return (
    <section className="mt-16 max-w-[680px]">
      <h2 className="condensed text-lg">{t.errors.example}</h2>
      <p className="mt-1 text-sm text-quiet">
        {t.verdict.what} {t.open.needs}
      </p>
      <Table className="mt-3">
        <thead>
          <Tr>
            {(["time", "loc", "picker", "order"] as const).map((r) => (
              <Th key={r} className={r === "picker" ? "max-sm:hidden" : undefined}>
                {t.check.roles[r]}
              </Th>
            ))}
          </Tr>
        </thead>
        <tbody>
          {ROWS.map((row) => (
            <Tr key={row[0]}>
              {row.map((v, i) => (
                <Td key={v} className={i === 2 ? "max-sm:hidden" : undefined}>
                  {v}
                </Td>
              ))}
            </Tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}
