import { FolderOpen, Keyboard, Moon, MoreHorizontal, Sun } from "lucide-react";
import { LANGS, useLang, useT } from "../i18n";
import { useStore } from "../store";
import { useTheme, type ThemeChoice } from "../theme";
import { Button } from "../ui/button";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuRadio, MenuSeparator, MenuTrigger } from "../ui/dropdown-menu";
import { Tooltip } from "../ui/tooltip";
import { useLogName } from "./parts";

export function Header() {
  const { t, lang } = useT();
  const setLang = useLang((s) => s.setLang);
  const { choice, theme, setTheme } = useTheme();
  const screen = useStore((s) => s.screen);
  const work = useStore((s) => s.work.file);
  const { setDialog, show } = useStore.getState();
  const log = useLogName();

  // The line says what is on the screen, not what was there before. Other screens name the file themselves.
  const file = screen === "work" ? work : null;
  const name = file ?? (screen === "verdict" ? log?.name : null);
  const when = !file && screen === "verdict" ? log?.when : null;

  const themes: { value: ThemeChoice; label: string }[] = [
    { value: "system", label: t.header.themes.system },
    { value: "day", label: t.header.themes.day },
    { value: "night", label: t.header.themes.night },
  ];
  const langs = LANGS.map((l) => ({ value: l.value, label: l.label, lang: l.tag }));
  const canReport = screen === "verdict";
  // One primary action on a screen: "Count the steps" and "Open another file" take over on theirs.
  const isPrimary = screen === "verdict";

  return (
    <header className="page-x flex h-16 items-center gap-x-4 sm:h-[68px]">
      <button
        type="button"
        onClick={() => {
          show("verdict");
          scrollTo({ top: 0, behavior: "smooth" });
        }}
        className="condensed shrink-0 text-lg"
      >
        Qadam
      </button>
      <p className="flex min-w-0 grow items-baseline text-sm text-quiet" title={name ? [name, when].filter(Boolean).join(", ") : undefined}>
        {name && <span className="truncate">{name}</span>}
        {when && <span className="shrink-0 whitespace-nowrap max-sm:hidden">{log?.sep}{when}</span>}
      </p>

      <div className="flex shrink-0 items-center gap-1 max-md:hidden">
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
          </MenuContent>
        </Menu>
        <Tooltip text={t.header.shortcuts} keys="?">
          <Button variant="ghost" size="icon" aria-label={t.header.shortcuts} onClick={() => setDialog("keys")}>
            <Keyboard />
          </Button>
        </Tooltip>
      </div>

      <div className="flex shrink-0 items-center gap-1">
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
          <Button variant={isPrimary ? "primary" : "secondary"} onClick={() => setDialog("open")} aria-label={t.header.open} className="md:ml-2">
            <FolderOpen className="sm:hidden" />
            <span className="max-sm:hidden">{t.header.open}</span>
          </Button>
        )}
      </div>
    </header>
  );
}
