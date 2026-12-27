import { useT } from "../i18n";
import { useStore } from "../store";
import { Dialog } from "../ui/dialog";

export function KeysDialog() {
  const { t } = useT();
  const open = useStore((s) => s.dialog === "keys");
  const setDialog = useStore((s) => s.setDialog);
  const rows: [string[], string][] = [
    [[t.keys.space], t.keys.play],
    [["←", "→"], t.keys.step],
    [["B"], t.keys.view],
    [["J", "K"], t.keys.trips],
    [["Enter"], t.keys.select],
    [["Esc"], t.keys.clear],
    [["O"], t.keys.open],
    [["R"], t.keys.report],
    [["?"], t.keys.help],
  ];
  return (
    <Dialog open={open} onOpenChange={(o) => setDialog(o ? "keys" : null)} title={t.keys.title} closeLabel={t.ui.close} className="w-[min(440px,calc(100vw-24px))]">
      <dl className="mt-4 grid gap-0.5">
        {rows.map(([keys, what]) => (
          <div key={what} className="flex min-h-9 items-center justify-between gap-6 text-sm">
            <dt>{what}</dt>
            <dd className="flex shrink-0 gap-1">
              {keys.map((k) => (
                <kbd key={k} className="grid h-7 min-w-7 place-items-center rounded-inner bg-ink/8 px-2 font-sans text-xs font-medium">
                  {k}
                </kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
