import { create } from "zustand";
import { recall, remember } from "./remember";

export type ThemeChoice = "system" | "day" | "night";
export type Theme = "day" | "night";

const dark = matchMedia("(prefers-color-scheme: dark)");
const resolve = (c: ThemeChoice): Theme => (c === "system" ? (dark.matches ? "night" : "day") : c);

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "day" ? "#E3E4E0" : "#1A1C1E");
}

const saved = recall<unknown>("theme", "system");
const first: ThemeChoice = saved === "day" || saved === "night" ? saved : "system";
apply(resolve(first));

export const useTheme = create<{ choice: ThemeChoice; theme: Theme; setTheme: (c: ThemeChoice) => void }>((set) => ({
  choice: first,
  theme: resolve(first),
  setTheme: (choice) => {
    remember("theme", choice);
    const theme = resolve(choice);
    apply(theme);
    set({ choice, theme });
  },
}));

dark.addEventListener("change", () => {
  if (useTheme.getState().choice !== "system") return;
  const theme = resolve("system");
  apply(theme);
  useTheme.setState({ theme });
});
