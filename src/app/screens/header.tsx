import { Moon, MoreHorizontal, Sun } from "lucide-react";
import { LANGS, useLang, useT } from "../i18n";
import { useStore } from "../store";
import { useTheme, type ThemeChoice } from "../theme";
import { quickScroll } from "../scroll";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuRadio, MenuSeparator, MenuTrigger } from "../ui/dropdown-menu";
import { Tooltip } from "../ui/tooltip";
import { useLogName } from "./parts";

export function Header() {
  const { t, lang } = useT();
  const setLang = useLang((s) => s.setLang);
  const { choice, theme, setTheme } = useTheme();
  const screen = useStore((s) => s.screen);
  const work = useStore((s) => s.work.file);
  const { setDialog, show, home } = useStore.getState();
  const sample = useStore((s) => s.screen === "verdict" && s.counted?.opened.sample);
  const log = useLogName();

  // The line says what is on the screen, not what was there before. Other screens name the file themselves.
  const file = screen === "work" ? work : null;
  const name = file ?? (screen === "verdict" ? log?.name : null);
  const when = !file && screen === "verdict" ? log?.when || null : null;

  const themes: { value: ThemeChoice; label: string }[] = [
    { value: "system", label: t.header.themes.system },
    { value: "day", label: t.header.themes.day },
    { value: "night", label: t.header.themes.night },
  ];
  const langs = LANGS.map((l) => ({ value: l.value, label: l.label, lang: l.tag }));
  const canReport = screen === "verdict";
  // One primary action on a screen: "Count the steps" and "Open another file" take over on theirs.
  const isPrimary = screen === "verdict";
  // Without a button at the end, the last icon has to stand on the margin itself, not its invisible box.
  const bare = screen === "error";

  const keys = (
    <>
      <MenuSeparator />
      <MenuItem onSelect={() => setDialog("keys")} className="justify-between gap-6">
        {t.header.shortcuts}
        <kbd className="font-sans text-quiet">?</kbd>
      </MenuItem>
    </>
  );

  return (
    <header className="page-x">
    <div className="flex h-16 items-center gap-x-4 sm:h-[68px]">
      <button
        type="button"
        onClick={() => {
          home();
          quickScroll(0);
        }}
        title={screen === "verdict" ? undefined : t.header.home}
        // Up by two pixels: its letters then stand on the same line as the smaller ones beside it.
        className="condensed relative -top-0.5 shrink-0 text-lg before:absolute before:-inset-x-2 before:-inset-y-2"
      >
        Qadam
      </button>
      <p className="flex min-w-0 grow items-baseline text-sm text-quiet" title={name ? [name, when].filter(Boolean).join(", ") : undefined}>
        {name && <span className={cn("truncate", sample && "max-lg:hidden")}>{name}</span>}
        {sample && <span className="shrink-0 whitespace-nowrap max-lg:hidden">{log?.sep}{t.header.sampleNote}</span>}
        {when && <span className={cn("shrink-0 whitespace-nowrap", sample ? "max-lg:hidden" : "max-sm:hidden")}>{log?.sep}{when}</span>}
      </p>

      <div className={cn("flex shrink-0 items-center gap-1 max-md:hidden", bare && "-mr-[11px]")}>
        {canReport && (
          <Button variant="ghost" className="px-3" onClick={() => show("report")}>
            {t.header.report}
          </Button>
        )}
        <Menu>
          <Tooltip text={t.header.language}>
            <MenuTrigger asChild>
              <Button variant="ghost" className="min-w-11 px-2.5" aria-label={t.header.language}>
                {LANGS.find((l) => l.value === lang)!.short}
              </Button>
            </MenuTrigger>
          </Tooltip>
          <MenuContent>
            <MenuRadio value={lang} onChange={setLang} options={langs} />
          </MenuContent>
        </Menu>
        <Menu>
          <Tooltip text={t.header.theme}>
            <MenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={t.header.theme}>
                {theme === "day" ? <Sun /> : <Moon />}
              </Button>
            </MenuTrigger>
          </Tooltip>
          <MenuContent>
            <MenuRadio value={choice} onChange={setTheme} options={themes} />
            {keys}
          </MenuContent>
        </Menu>
      </div>

      <div className={cn("flex shrink-0 items-center gap-1", bare && "max-md:-mr-[11px]")}>
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="icon" className="md:hidden" aria-label={`${t.header.language}, ${t.header.theme}`}>
              <MoreHorizontal />
            </Button>
          </MenuTrigger>
          <MenuContent>
            {canReport && (
              <>
                <MenuItem onSelect={() => show("report")}>{t.header.report}</MenuItem>
                <MenuSeparator />
              </>
            )}
            <MenuLabel>{t.header.language}</MenuLabel>
            <MenuRadio value={lang} onChange={setLang} options={langs} />
            <MenuSeparator />
            <MenuLabel>{t.header.theme}</MenuLabel>
            <MenuRadio value={choice} onChange={setTheme} options={themes} />
          </MenuContent>
        </Menu>
        {screen !== "error" && (
          <Button variant={isPrimary ? "primary" : "secondary"} onClick={() => setDialog("open")} className="max-sm:px-3 md:ml-2">
            <span className="sm:hidden">{t.header.openShort}</span>
            <span className="max-sm:hidden">{t.header.open}</span>
          </Button>
        )}
      </div>
    </div>
      {/* On a phone or a tablet there is no room for it beside the buttons, and it has to be read. */}
      {sample && <p className="-mt-2 text-sm text-quiet lg:hidden">{[name, t.header.sampleNote, ...(when ? [when] : [])].join(log?.sep)}</p>}
    </header>
  );
}
