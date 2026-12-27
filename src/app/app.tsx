import { useEffect, useRef } from "react";
import { applyLang, fill, useT } from "./i18n";
import { useKeys } from "./keys";
import { Check } from "./screens/check";
import { Failed } from "./screens/failed";
import { Header } from "./screens/header";
import { KeysDialog } from "./screens/keys-dialog";
import { DropAnywhere, OpenDialog, pickFile } from "./screens/open";
import { Report } from "./screens/report";
import { Verdict } from "./screens/verdict";
import { Working } from "./screens/work";
import { useStore } from "./store";
import { TooltipProvider } from "./ui/tooltip";

export function App() {
  const { t, lang } = useT();
  const { screen, counted, opened, settings, preview, notice, setDialog, show, toggleReport } = useStore();
  useEffect(() => applyLang(lang), [lang]);
  /** The page has shown its first result. Until then nobody asked for a screen, so none takes the focus. */
  const begun = useRef(false);
  useEffect(() => {
    scrollTo(0, 0);
    if (begun.current) {
      // Whoever uses a keyboard or a screen reader starts where the new screen starts.
      const h1 = document.querySelector<HTMLElement>("main h1");
      h1?.setAttribute("tabindex", "-1");
      h1?.focus({ preventScroll: true });
    }
    if (screen !== "work") begun.current = true;
  }, [screen]);
  useKeys({
    // Where a file can't be read, the button there goes straight to the file picker.
    o: () => (screen === "error" ? pickFile() : setDialog("open")),
    r: toggleReport,
    "?": () => setDialog("keys"),
    ...(screen === "report" ? { Escape: () => show("verdict") } : {}),
  });

  return (
    <TooltipProvider>
      <div className="mx-auto max-w-[1680px]">
        <div className="no-print">
          <Header />
          {notice && (
            <p role="status" className="page-x pb-2 text-sm">
              {notice.kind === "gone" ? t.open.gone : fill(t.open.onlyFirst, { file: notice.file })}
            </p>
          )}
        </div>
        {screen === "work" && <Working />}
        {screen === "check" && opened && settings && <Check opened={opened} settings={settings} preview={preview} />}
        {screen === "error" && <Failed />}
        {screen === "verdict" && counted && <Verdict counted={counted} />}
        {screen === "report" && counted && <Report counted={counted} />}
      </div>
      <OpenDialog />
      <KeysDialog />
      <DropAnywhere />
    </TooltipProvider>
  );
}
