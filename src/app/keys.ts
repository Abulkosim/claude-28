import { useEffect, useRef } from "react";

const BUSY = "input, textarea, [contenteditable], [role=dialog], [role=menu], [role=listbox], [role=combobox]";
const OWN: Record<string, string> = {
  " ": "button, a, summary",
  Enter: "button, a, summary",
  ArrowLeft: "[role=slider], [role=radio], [role=group]",
  ArrowRight: "[role=slider], [role=radio], [role=group]",
};

/**
 * Single-key shortcuts for the page. They stay out of the way of whatever has
 * focus: typing in a field, arrows on a slider, space on a button.
 */
export function useKeys(map: Record<string, (e: KeyboardEvent) => void>) {
  const live = useRef(map);
  live.current = map;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.length === 1 ? (byPlace(e) ?? e.key.toLowerCase()) : e.key;
      const run = live.current[key];
      const at = e.target instanceof Element ? e.target : null;
      if (!run || at?.closest(BUSY) || (OWN[key] && at?.closest(OWN[key])) || document.querySelector("[role=dialog]")) return;
      e.preventDefault();
      run(e);
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, []);
}

/** On a Russian or Uzbek Cyrillic layout "j" types "о". The key's place on the board says what was meant. */
function byPlace(e: KeyboardEvent): string | null {
  return /[a-z]/i.test(e.key) ? null : (/^Key([A-Z])$/.exec(e.code)?.[1].toLowerCase() ?? null);
}
