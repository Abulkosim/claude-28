import { create } from "zustand";
import { DEFAULT_PARAMS, type AuditParams } from "../engine/types";
import { data, hasLocation, locationColumns, ReadFailure, type Counted, type Opened, type Preview, type ReadCode, type Settings, type Work } from "./data";
import { mostRate, type Assumptions } from "./money";
import { hadFile, recall, remember, setHadFile } from "./remember";

export type Screen = "work" | "verdict" | "check" | "error" | "report";
export type View = "walked" | "best";

export const CURRENCIES = ["EUR", "USD", "GBP", "UZS", "RUB", "KZT", "CNY", "PLN", "TRY", "AED"];

/** Only what the person set. The rest comes from `assumed`. */
function savedAssumptions(): Partial<Assumptions> {
  const s = recall<Partial<Assumptions>>("assumptions", {}) ?? {};
  const own: Partial<Assumptions> = {};
  for (const k of ["speed", "days", "rate"] as const) if (typeof s[k] === "number" && Number.isFinite(s[k]) && s[k] > 0) own[k] = s[k];
  // A rate means nothing without its currency.
  if (own.rate !== undefined && CURRENCIES.includes(s.currency ?? "") && own.rate <= mostRate(s.currency!)) own.currency = s.currency;
  else delete own.rate;
  return own;
}

interface State {
  screen: Screen;
  /** What is being worked on, while screen is "work". */
  work: { file: string | null; at: Work | null };
  /** The file on "Check the reading". */
  opened: Opened | null;
  settings: Settings | null;
  preview: Preview | null;
  error: { code: ReadCode | "count"; file: string } | null;
  /** The last finished count. It stays while another file is read, so there is always a way back. */
  counted: Counted | null;
  params: AuditParams;
  recounting: boolean;
  view: View;
  /** Index of the trip shown on the floor. */
  trip: number | null;
  dialog: "open" | "keys" | null;
  /** What the person set of their own numbers. */
  own: Partial<Assumptions>;
  /** One quiet line about something that just happened. It goes with the next screen. */
  notice: { kind: "onlyFirst"; file: string } | { kind: "gone" } | null;

  start(wanted?: string): Promise<void>;
  /** Files are read one at a time. With several, the first is opened. */
  openFile(file: File, more?: boolean): Promise<void>;
  /** Other sheets of the workbook on the check screen. */
  openSheets(sheets: string[]): Promise<void>;
  openSample(): Promise<void>;
  /** Back to "Check the reading" for the log on screen. */
  recheck(): Promise<void>;
  change(patch: Partial<Settings>): void;
  recut(split: Settings["pattern"]["split"]): Promise<void>;
  /** With `anyway`, the stop-level doubts are taken along instead of holding the count. */
  count(anyway?: boolean): Promise<void>;
  /** Calls off the reading or counting on screen, and always lands on a screen that works. */
  cancel(): void;
  /** The verdict, from anywhere. */
  home(): void;
  setParams(patch: Partial<AuditParams>): void;
  assume(patch: Partial<Assumptions>): void;
  setView(view: View): void;
  setTrip(trip: number | null): void;
  setDialog(dialog: State["dialog"]): void;
  show(screen: "verdict" | "report" | "check"): void;
  /** The report and back, only from the two screens that have a button for it. */
  toggleReport(): void;
}

/** Only the newest job may write to the store. */
let job = 0;
/** A preview is being made; another is wanted after it. */
let looking = false;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;

export const useStore = create<State>((set, get) => {
  const look = async () => {
    // One at a time, and after it only the newest: a held-down button must not queue up fifty.
    if (looking) return void (again = true);
    looking = true;
    do {
      again = false;
      const { opened, settings } = get();
      if (!opened || !settings) break;
      const current = () => get().opened === opened && !again;
      try {
        const preview = await data.preview(opened.id, settings);
        if (current()) set({ preview });
      } catch {
        if (current() && get().screen === "check") set({ preview: null, error: { code: "unknown", file: opened.fileName }, screen: "error" });
      }
    } while (again);
    looking = false;
  };

  /** A recount that never finishes must not leave its limits beside the old result. */
  const endRecount = () => {
    clearTimeout(timer);
    const { recounting, counted } = get();
    if (recounting) set({ recounting: false, ...(counted && { params: counted.input.params }) });
  };

  const run = async (opened: Opened, settings: Settings) => {
    const mine = ++job;
    endRecount();
    set({ screen: "work", work: { file: opened.sample ? null : opened.fileName, at: null } });
    try {
      const counted = await data.count(opened, settings, get().params, (at) => mine === job && set((s) => ({ work: { ...s.work, at } })));
      if (mine !== job) return;
      set({ counted, opened, settings, screen: "verdict", trip: null, view: "walked", recounting: false });
      scrollTo(0, 0);
    } catch {
      if (mine === job) set({ screen: "error", error: { code: "count", file: opened.fileName } });
    }
  };

  const take = async (opened: Opened, mine: number) => {
    if (mine !== job) return false;
    const preview = await data.preview(opened.id, opened.settings);
    if (mine === job) set({ opened, settings: opened.settings, preview });
    return mine === job;
  };

  return {
    screen: "work",
    work: { file: null, at: null },
    opened: null,
    settings: null,
    preview: null,
    error: null,
    counted: null,
    params: DEFAULT_PARAMS,
    recounting: false,
    view: "walked",
    trip: null,
    dialog: null,
    own: savedAssumptions(),
    notice: null,

    async start(wanted) {
      const gone = hadFile();
      await get().openSample();
      if (gone) set({ notice: { kind: "gone" } });
      else if (wanted === "#report") get().show("report");
    },

    async openSample() {
      const mine = ++job;
      endRecount();
      setHadFile(false);
      set({ notice: null, screen: "work", dialog: null, work: { file: null, at: null } });
      try {
        const opened = await data.openSample();
        if (await take(opened, mine)) await run(opened, opened.settings);
      } catch {
        if (mine === job) set({ screen: "error", error: { code: "count", file: "" } });
      }
    },

    async openFile(file, more = false) {
      const mine = ++job;
      endRecount();
      set({ screen: "work", dialog: null, preview: null, notice: more ? { kind: "onlyFirst", file: file.name } : null, work: { file: file.name, at: null } });
      scrollTo(0, 0);
      try {
        const opened = await data.readFile(file, (at) => mine === job && set((s) => ({ work: { ...s.work, at } })));
        if (!(await take(opened, mine))) return;
        setHadFile(true);
        set({ screen: "check" });
      } catch (e) {
        if (mine === job) set({ screen: "error", error: { code: e instanceof ReadFailure ? e.code : "unknown", file: file.name } });
      }
    },

    async openSheets(sheets) {
      const { opened } = get();
      if (!opened) return;
      const mine = ++job;
      endRecount();
      set({ screen: "work", work: { file: opened.fileName, at: null } });
      try {
        const next = await data.openSheets(opened, sheets, (at) => mine === job && set((s) => ({ work: { ...s.work, at } })));
        if (await take(next, mine)) set({ screen: "check" });
      } catch (e) {
        if (mine === job) set({ screen: "error", error: { code: e instanceof ReadFailure ? e.code : "unknown", file: `${opened.fileName}, ${sheets.join(", ")}` } });
      }
    },

    async recheck() {
      const { counted } = get();
      if (!counted) return;
      job++;
      endRecount();
      set({ notice: null, opened: counted.opened, settings: counted.settings, screen: "check", dialog: null });
      scrollTo(0, 0);
      await look();
    },

    change(patch) {
      const { opened, settings } = get();
      if (!opened || !settings) return;
      const next = { ...settings, ...patch };
      const { mapping: was } = settings;
      // The order of day and month belongs to the column it was asked about.
      if (patch.mapping && (patch.mapping.time !== was.time || patch.mapping.date !== was.date)) next.monthFirst = false;
      // A rule was chosen for the columns it was chosen with.
      if (patch.mapping && (["tour", "order", "picker"] as const).some((r) => patch.mapping![r] !== was[r])) next.trips = { rule: "auto" };
      set({ settings: next });
      if (patch.mapping && hasLocation(patch.mapping) && locationColumns(patch.mapping).join() !== locationColumns(was).join()) {
        const mapping = patch.mapping;
        void data.guessPattern(opened.id, mapping).then((pattern) => {
          if (get().settings?.mapping === mapping) get().change({ pattern });
        });
        return;
      }
      void look();
    },

    async recut(split) {
      const { opened, settings } = get();
      if (!opened || !settings) return;
      // Say it at once, then fill in the parts.
      const pending = { ...settings, pattern: { ...settings.pattern, split } };
      set({ settings: pending });
      const pattern = await data.guessPattern(opened.id, settings.mapping, split);
      if (get().settings === pending) get().change({ pattern });
    },

    async count(anyway = false) {
      const { opened, settings, preview } = get();
      if (!opened || !settings || (!anyway && preview?.doubts.some((d) => d.level === "stop"))) return;
      set({ notice: null });
      await run(opened, settings);
    },

    cancel() {
      job++;
      data.stop();
      const { opened, preview, counted } = get();
      if (opened && preview && !opened.sample) set({ screen: "check" });
      else if (counted) set({ screen: "verdict" });
      else void get().openSample();
    },

    home() {
      if (get().screen === "work") {
        job++;
        data.stop();
      }
      if (get().counted) set({ screen: "verdict", dialog: null });
      else void get().openSample();
    },

    setParams(patch) {
      const { counted } = get();
      const params = { ...get().params, ...patch };
      set({ params });
      if (!counted) return;
      clearTimeout(timer);
      set({ recounting: true });
      timer = setTimeout(async () => {
        const mine = ++job;
        try {
          const next = await data.count(counted.opened, counted.settings, params, () => {}, counted.shift);
          if (mine === job) set({ counted: next, recounting: false });
        } catch {
          if (mine === job) set({ recounting: false, params: counted.input.params });
        }
      }, 350);
    },

    assume(patch) {
      const own = { ...get().own, ...patch };
      remember("assumptions", own);
      set({ own });
    },

    setView: (view) => set({ view }),
    setTrip: (trip) => set({ trip }),
    setDialog: (dialog) => set({ dialog }),
    toggleReport() {
      const { screen, show } = get();
      if (screen === "verdict") show("report");
      else if (screen === "report") show("verdict");
    },
    show(screen) {
      const s = get();
      if (screen === "check" ? !s.opened : !s.counted) return;
      set({ screen, dialog: null, notice: null });
    },
  };
});

/** The two places worth a link and a working Back button. */
export function linkAddressBar() {
  const hashOf = (s: Screen) => (s === "report" ? "#report" : s === "check" ? "#check" : "");
  useStore.subscribe((s, prev) => {
    if (s.screen === prev.screen || s.screen === "work" || s.screen === "error") return;
    const want = hashOf(s.screen);
    if (location.hash === want) return;
    try {
      history.pushState(null, "", want || location.pathname + location.search);
    } catch {
      /* some hosts forbid it; the page works without */
    }
  });
  addEventListener("popstate", () => {
    const s = useStore.getState();
    if (s.screen === "work") return;
    s.show(location.hash === "#report" ? "report" : location.hash === "#check" ? "check" : "verdict");
  });
}
