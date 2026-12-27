import { useEffect } from "react";
import { applyLang, useT } from "./i18n";
import { useKeys } from "./keys";
import { Check } from "./screens/check";
import { Failed } from "./screens/failed";
import { Header } from "./screens/header";
import { KeysDialog } from "./screens/keys-dialog";
import { DropAnywhere, OpenDialog } from "./screens/open";
import { Report } from "./screens/report";
import { Verdict } from "./screens/verdict";
import { Working } from "./screens/work";
import { useStore } from "./store";
import { TooltipProvider } from "./ui/tooltip";

export function App() {
  const { lang } = useT();
  const { screen, counted, opened, settings, preview, setDialog, show } = useStore();
  useEffect(() => applyLang(lang), [lang]);
  // Braces matter: scrollTo returns a promise in current Chrome, and an effect must not.
  useEffect(() => {
    scrollTo(0, 0);
  }, [screen]);
  useKeys({
    o: () => setDialog("open"),
    r: () => show(screen === "report" ? "verdict" : "report"),
    "?": () => setDialog("keys"),
    ...(screen === "report" ? { Escape: () => show("verdict") } : {}),
  });

  return (
    <TooltipProvider>
      <div className="mx-auto max-w-[1560px]">
        <div className="no-print">
          <Header />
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
