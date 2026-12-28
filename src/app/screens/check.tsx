import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ColumnMapping, Doubt, DoubtKind, FloorParams, LocationPattern, Role, TokenRole } from "../../engine/types";
import { fitOfRows, whyNone } from "../cause";
import { hasDates, hasLocation, type Dates, type Opened, type Preview, type Settings } from "../data";
import { fill, Rich, useT, type Dict } from "../i18n";
import { useKeys } from "../keys";
import { pageTop, quickScroll } from "../scroll";
import { useStore } from "../store";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { Input } from "../ui/input";
import { NumberField } from "../ui/number-field";
import { Select } from "../ui/select";
import { Switch } from "../ui/switch";
import { Segmented } from "../ui/toggle-group";
import { Cut, RowsToCount, Sheets } from "./cut";
import { DoubtLines } from "./doubts";
import { Field, Plan } from "./parts";
import { Skipped } from "./skipped";
import { toCheck } from "./trust";

const ROLES: Role[] = ["time", "date", "loc", "picker", "order", "tour", "sku", "qty"];
const TOKENS: TokenRole[] = ["zone", "aisle", "bay", "level", "slot", "ignore"];
const NONE = "none";
const JOINED = "joined";
const SURE = 0.6;
const HEAD = "condensed text-lg";

/** The part of the screen where a doubt is settled, and the columns to open there. */
const FIX: Partial<Record<DoubtKind, { at: string; roles?: Role[] }>> = {
  "no-time": { at: "col-time", roles: ["time"] },
  "no-walk-order": { at: "col-time", roles: ["time"] },
  "scanned-later": { at: "col-time", roles: ["time"] },
  "no-trip-column": { at: "col-picker", roles: ["picker", "order", "tour"] },
  "no-picker-column": { at: "col-picker", roles: ["picker"] },
  "giant-trips": { at: "trips", roles: ["order", "tour"] },
  "long-trips": { at: "trips", roles: ["order", "tour"] },
  "too-far-for-the-clock": { at: "building" },
  "even-scans": { at: "col-time", roles: ["time"] },
};

/** The same for doubts that don't stop anyone. */
const LEADS: Partial<Record<DoubtKind, string>> = {
  "two-readings": "trips",
  "orders-merged": "trips",
  "one-pick-trips": "trips",
  "no-picker-column": "col-picker",
  "too-far-for-the-clock": "building",
  "deep-floor": "building",
  "rows-filtered": "rows",
  "trips-merged": "trips",
  "trips-handed-over": "trips",
  "blank-trips": "trips",
  "shared-names": "col-picker",
  "no-dates": "col-date",
};

/** Under this many picks a missing floor says nothing about the codes. */
const FEW = 10;

export function Check({ opened, settings, preview }: { opened: Opened; settings: Settings; preview: Preview | null }) {
  const { t, f } = useT();
  const { change, count, show, openSheets } = useStore.getState();
  const counted = useStore((s) => s.counted);
  const { mapping, pattern, floor } = settings;

  const names = preview?.floor.aisleNames ?? [];
  const bays = preview?.floor.bays ?? 0;
  const locations = preview ? Object.keys(preview.floor.stops).length : 0;
  const parts = pattern.roles;
  const modelled = !preview || (locations > 0 && preview.floor.layout.aisles > 1);
  const none = ({ cause, at }: ReturnType<typeof whyNone>) => ({ say: t.check.noPicks[cause], at });
  const badTime = (preview?.issues.find((i) => i.kind === "bad-time")?.count ?? 0) > opened.rows / 2;
  const badParts = !parts.includes("aisle") || parts.filter((r) => r === "bay").length !== 1;
  // The real cause first: without picks there is no floor either.
  const problem: { say: string; at?: string } | null = !hasLocation(mapping)
    ? { say: t.check.needLoc, at: "col-loc" }
    : !preview
      ? null
      : badTime
        ? { say: t.check.badTime, at: "col-time" }
        : badParts
          ? { say: t.check.needAisle, at: "codes" }
          : preview.picks === 0
            ? none(whyNone({ ...preview, unknown: preview.floor.unknown.length }))
            : !modelled
              ? preview.picks < FEW
                ? { say: t.check.tooFew(preview.picks) }
                : { say: t.check.needAisle, at: "codes" }
              : null;
  const lostFloor = preview !== null && !modelled && (problem?.at === "codes" || problem === null);
  const shape = (p: Partial<FloorParams>) => change({ floor: { ...floor, ...p } });
  // Two years in one log is often a wrong date, so then the year is shown.
  const newYear = !!preview?.span && new Date(preview.span[0]).getUTCFullYear() !== new Date(preview.span[1]).getUTCFullYear();
  const when = (ms: number) => (hasDates(ms) ? `${f.date(ms, newYear)}${f.lang === "zh" ? " " : ", "}${f.time(ms)}` : f.time(ms));
  const readAs = ({ order, sep }: Dates) => (order === "none" ? t.check.datesNone : order ? fill(t.check.dates, { order: order.map((o) => t.check.dateParts[o]).join(sep) }) : "");
  const ready = !problem && preview !== null;

  // The bar at the foot already says what is wrong, so the doubt that says the same stays out.
  const doubts = preview ? toCheck(preview.doubts, problem !== null, preview.picks) : [];
  const stop = ready ? doubts.find((d) => d.level === "stop") : undefined;
  const only = (preview?.trips.choices.length ?? 0) < 2;
  const settle = stop && (FIX[stop.kind] ?? { at: "codes" });
  /** Where the first action leads when it is not to count. With one way to cut the trips, the columns are what can change. */
  const aim = problem ? problem.at : settle?.at === "trips" && only ? "col-order" : settle?.at;
  const aimRoles = problem ? (ROLES.filter((r) => `col-${r}` === aim) as Role[]) : (settle?.roles ?? []);

  const [cutting, setCutting] = useState(false);
  /** Columns whose select the person asked for. */
  const [editing, setEditing] = useState<Role[]>([]);
  const goTo = (id: string) =>
    // After the select is there.
    requestAnimationFrame(() => {
      const el = document.getElementById(id);
      if (el) quickScroll(pageTop(el) - 24, () => el.querySelector<HTMLElement>("[role=radio][data-state=checked], [role=combobox], input, button")?.focus({ preventScroll: true }));
    });
  const fix = () => {
    if (!aim) return;
    if (aim.startsWith("col-")) setEditing((e) => [...new Set([...e, ...aimRoles])]);
    if (aim === "trips") setCutting(true);
    goTo(aim);
  };

  /** The way out of a doubt that is not the first action. A column left out is put to use in one click. */
  const way = (d: Doubt) => {
    const col = opened.headers.indexOf(d.example ?? "");
    const at = LEADS[d.kind] ?? (col < 0 ? null : d.kind === "zone-left-out" && mapping.loc !== null ? "zone" : d.kind === "unused-cart" ? "cart" : null);
    if (!at || (at === "trips" && only)) return null;
    const act = () => {
      if (at === "zone") return change({ mapping: { ...mapping, loc: null, locParts: [col, mapping.loc!] } });
      if (at === "cart") return change({ mapping: { ...mapping, tour: col } });
      if (at === "trips") setCutting(true);
      if (at.startsWith("col-")) setEditing((e) => [...new Set<Role>([...e, at.slice(4) as Role])]);
      goTo(at);
    };
    return (
      <>
        {f.gap}
        <Button variant="text" className="inline whitespace-normal text-left text-base font-normal" onClick={act}>
          {at === "zone" ? t.check.addZone(d.example!) : at === "cart" ? t.check.useTrip(d.example!) : fixLabel(t, at)}
        </Button>
      </>
    );
  };

  // Enter can come before the first preview does. It is kept, not lost.
  const [asked, setAsked] = useState(false);
  const go = () => (aim ? fix() : ready ? void count() : setAsked(!preview));
  useEffect(() => {
    if (!asked || !preview) return;
    setAsked(false);
    if (ready && !stop) void count();
  }, [asked, preview, ready, stop, count]);
  useKeys({ Enter: go });

  const side = useRef<HTMLDivElement>(null);
  const plan = useRef<HTMLDivElement>(null);
  const maxHeight = usePlanHeight(side, plan);
  const at = useRef<number | null>(null);

  const lost = preview ? Math.max(0, opened.rows - preview.picks) : 0;
  const cross = floor.crossEvery !== null && (bays === 0 || floor.crossEvery < bays);
  const sheets = opened.sheets.filter((s) => s.rows > 0);

  return (
    <main className="page-x animate-appear pb-40 pt-4 sm:pt-6">
      <h1 className="condensed text-2xl">{t.check.title}</h1>
      <p className="mt-1.5 break-words text-sm text-quiet">
        {opened.fileName}, {t.check.rows(opened.rows)}
      </p>
      {doubts.length > 0 && (
        <div className="mt-4 grid max-w-[80ch] gap-1.5 text-base" role="status">
          <DoubtLines doubts={doubts} action={(d) => d !== stop && way(d)} />
        </div>
      )}
      {preview && modelled && preview.picks > 0 && (
        <p className="mt-4 text-lg">
          {t.check.summary(preview.picks, preview.tours, preview.floor.layout.aisles)}
          {f.gap}
          {lost ? (
            <>
              {!doubts.some((d) => d.kind === "many-left-out") && `${t.check.summarySkipped(lost)}${f.gap}`}
              <Button variant="text" className="inline text-lg font-normal" onClick={() => goTo("skipped")}>
                {t.check.summaryLink}
              </Button>
            </>
          ) : (
            t.check.summaryNone
          )}
        </p>
      )}
      {preview && modelled && preview.picks > 0 && (
        <Cut trips={preview.trips} column={opened.headers[mapping.tour ?? -1] ?? ""} open={cutting} onOpen={setCutting} onChange={(trips) => change({ trips })} />
      )}
      {sheets.length > 1 && (sheets.filter((s) => s.log || s.read).length > 1 || doubts.some((d) => d.kind === "not-first-sheet")) && (
        <Sheets key={opened.id} sheets={sheets} onRead={(names) => void openSheets(names)} />
      )}

      <div className="mt-10 grid gap-x-20 gap-y-14 lg:grid-cols-[minmax(0,500px)_minmax(0,1fr)]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-14">
          {preview && preview.kinds.length > 0 && <RowsToCount kinds={preview.kinds} filter={mapping.rows ?? null} onChange={(rows) => change({ mapping: { ...mapping, rows } })} />}
          <Columns key={opened.id} opened={opened} mapping={mapping} preview={preview} editing={editing} onEdit={(r) => setEditing((e) => [...e, r])} onChange={(m) => change({ mapping: m })} />
          <Codes pattern={pattern} examples={preview?.pattern.examples ?? pattern.examples} fit={preview && fitOfRows(preview)} />
          <Building floor={floor} names={names} onChange={shape} />
          {preview && (
            <section id="skipped">
              <h2 className={HEAD}>{t.check.skipped}</h2>
              <div className="mt-2 text-sm">
                <Skipped issues={preview.issues} unknown={preview.floor.unknown} doubts={preview.doubts} lost={lost} />
              </div>
            </section>
          )}
        </div>

        <div className="min-w-0 max-lg:order-first">
          <div ref={side} className="lg:sticky lg:top-6">
            <h2 className={HEAD}>{t.check.floor}</h2>
            <p className="mt-1 min-h-[21px] text-sm text-quiet">{preview && modelled && t.check.floorSize(preview.floor.layout.aisles, bays, locations)}</p>
            <div className="mt-3 border-y border-rule py-3">
              <p className="text-sm text-quiet">{t.check.floorNote}</p>
              <div className="mt-1 grid gap-x-10 xl:grid-cols-[auto_minmax(0,1fr)]">
                <Toggle id="paired" label={t.check.paired} note={t.check.pairedNote} on={floor.pairedRacks} onChange={(pairedRacks) => shape({ pairedRacks })} />
                <Toggle
                  id="cross"
                  label={t.check.cross}
                  note={floor.crossEvery !== null && !cross ? t.check.crossNone(bays) : cross ? t.check.crossEvery(floor.crossEvery!) : undefined}
                  on={cross}
                  disabled={bays > 0 && bays < 3}
                  // Half way down is the usual place.
                  onChange={(on) => shape({ crossEvery: on ? Math.max(2, Math.round((bays || 30) / 2)) : null })}
                >
                  {cross && (
                    <NumberField className="ml-auto w-28 shrink-0" label={t.check.crossEvery(floor.crossEvery!)} value={floor.crossEvery!} min={2} max={Math.max(2, (bays || 200) - 1)} step={1} onChange={(v) => shape({ crossEvery: Math.round(v) })} />
                  )}
                </Toggle>
              </div>
            </div>
            <div ref={plan} className="mt-4">
              {preview && modelled ? (
                // A shortcut for the pointer. The list "Where the door is" does the same from the keyboard.
                <div className="cursor-pointer" onClick={() => at.current !== null && shape({ depot: at.current })}>
                  <Plan floor={preview.floor} maxHeight={maxHeight} onHoverAisle={(a) => (at.current = a)} className="w-full" />
                </div>
              ) : (
                <div className="flex min-h-[280px] w-full items-center bg-rack/40 p-6 sm:p-10">{lostFloor && <p className="max-w-[46ch] text-base">{t.check.noFloor}</p>}</div>
              )}
            </div>
            <div className="mt-3 grid gap-1 text-sm text-quiet">
              {preview && modelled && <p><span className="pointer-coarse:hidden">{t.check.doorClick}</span><span className="hidden pointer-coarse:inline">{t.check.doorTap}</span></p>}
              {preview?.span && !preview.noClock && (
                <p>
                  {fill(t.check.firstLast, { first: when(preview.span[0]), last: when(preview.span[1]) })}
                  {f.gap}
                  {readAs(preview.dates)}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Always in reach: if the guess is right, this is the only thing to press. */}
      <div id="go" className="fixed inset-x-0 bottom-0 z-30 border-t border-rule bg-floor">
        <div className="page-x mx-auto flex max-w-[1680px] flex-wrap items-center justify-end gap-x-3 gap-y-2 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
          <p className={cn("min-w-0 grow text-sm max-sm:basis-full", problem ? "text-ink" : "text-quiet")} role="status">
            {problem?.say ?? (preview && t.check.picks(preview.picks, preview.tours))}
          </p>
          <div className="flex min-w-0 gap-2 max-sm:w-full max-sm:flex-wrap">
            {counted && (
              <Button variant="ghost" size="lg" className="max-sm:px-3" onClick={() => show("verdict")}>
                {t.ui.cancel}
              </Button>
            )}
            {stop && (
              <Button size="lg" className="max-sm:grow" onClick={() => void count(true)}>
                {t.check.anyway}
              </Button>
            )}
            <Button variant="primary" size="lg" onClick={go} disabled={!ready && !aim} className="max-sm:grow">
              {aim ? fixLabel(t, aim) : t.check.go}
            </Button>
          </div>
        </div>
      </div>
    </main>
  );
}

const fixLabel = (t: Dict, at: string) => (at === "trips" ? t.check.fixTrips : at === "codes" ? t.check.fixCodes : at === "building" ? t.check.fixBuilding : at === "rows" ? t.check.fixRows : t.check.fixColumns);

/** Room for the plan before anyone scrolls: down to the bar at the foot, with the door clear of it. */
function usePlanHeight(side: React.RefObject<HTMLElement | null>, plan: React.RefObject<HTMLElement | null>) {
  const [height, setHeight] = useState<number>();
  useLayoutEffect(() => {
    const measure = () => {
      if (innerWidth < 640) return setHeight(undefined);
      // The column sticks, so its parent says where it starts.
      const above = plan.current!.getBoundingClientRect().top - side.current!.getBoundingClientRect().top;
      const top = side.current!.parentElement!.getBoundingClientRect().top + scrollY + above;
      setHeight(Math.max(260, Math.min(560, Math.round(document.documentElement.clientHeight - top - 88))));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(side.current!);
    addEventListener("resize", measure);
    return () => {
      watch.disconnect();
      removeEventListener("resize", measure);
    };
  }, [side, plan]);
  return height;
}

/** A switch, right before the words it belongs to. */
function Toggle({ id, label, note, on, disabled, onChange, children }: { id: string; label: string; note?: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void; children?: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center gap-3 py-1">
      <Switch id={id} checked={on} disabled={disabled} onCheckedChange={onChange} />
      <label htmlFor={id} className="min-w-0 text-sm">
        {label}
        {note && <span className="block text-xs text-quiet">{note}</span>}
      </label>
      {children}
    </div>
  );
}

interface ColumnsProps {
  opened: Opened;
  mapping: ColumnMapping;
  preview: Preview | null;
  editing: Role[];
  onEdit: (role: Role) => void;
  onChange: (m: ColumnMapping) => void;
}

function Columns({ opened, mapping, preview, editing, onEdit, onChange }: ColumnsProps) {
  const { t, f } = useT();
  const change = useStore((s) => s.change);
  const monthFirst = useStore((s) => s.settings?.monthFirst ?? false);
  const columns = opened.headers.map((h, i) => ({ value: String(i), label: h || `${i + 1}`, hint: opened.samples[i]?.[0] }));
  const guessed = opened.settings.mapping;
  const parts = mapping.loc === null ? mapping.locParts : undefined;
  const dates = preview?.dates;

  const pick = (role: Role, v: string) => {
    if (role !== "loc") return onChange({ ...mapping, [role]: v === NONE ? null : Number(v) });
    const { locParts: _, ...rest } = mapping;
    if (v === JOINED) onChange({ ...rest, loc: null, locParts: guessed.locParts ?? (mapping.loc === null ? [] : [mapping.loc]) });
    else onChange({ ...rest, loc: v === NONE ? null : Number(v) });
  };
  const setPart = (i: number, v: string) => {
    const next = [...(parts ?? [])];
    if (v === NONE) next.splice(i, 1);
    else next[i] = Number(v);
    onChange({ ...mapping, loc: null, locParts: next });
  };

  const missing = (role: Role, m: ColumnMapping) => (role === "loc" ? !hasLocation(m) : role === "time" && m.time === null && m.date === null);
  /** What needs the person is asked first, and keeps its place while they answer. */
  const asked = useMemo(() => ROLES.filter((r) => missing(r, guessed) || (opened.confidence[r] ?? 1) < SURE), [opened, guessed]);
  const order = [...asked, ...ROLES.filter((r) => !asked.includes(r))];

  return (
    <section id="columns">
      <h2 className={HEAD}>{t.check.columns}</h2>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)]">
        {order.map((role) => {
          const col = mapping[role];
          const joined = role === "loc" && parts !== undefined;
          const absent = missing(role, mapping);
          const unsure = !absent && (opened.confidence[role] ?? 1) < SURE && guessed[role] === col && (!joined || guessed.locParts === parts);
          const seen = joined ? (preview?.pattern.examples ?? []).slice(0, 3).map((e) => e.code) : col === null ? [] : (opened.samples[col] ?? []);
          // A time is long, and one that is whole says more than three that are cut.
          const long = role === "time" || role === "date";
          const some = long ? seen.slice(0, 1) : seen;
          const note = absent ? t.check.needed : [...(unsure ? [t.check.unsure] : []), ...some].join(", ");
          const options = [{ value: NONE, label: t.check.none }, ...(role === "loc" ? [{ value: JOINED, label: t.check.joined }] : []), ...columns];
          const open = asked.includes(role) || editing.includes(role) || absent;
          return (
            <Fragment key={role}>
              <div id={`col-${role}`} className="scroll-mt-6">
                {open ? (
                  <Row label={t.check.roles[role]} note={note} loud={unsure || absent} whole={long}>
                    <Select className={cn("w-full", col === null && !joined && "text-quiet")} label={t.check.roles[role]} value={joined ? JOINED : col === null ? NONE : String(col)} onChange={(v) => pick(role, v)} options={options} />
                  </Row>
                ) : (
                  <div className="flex min-h-11 items-baseline gap-4 py-2.5 text-sm">
                    <p className={cn("min-w-0 grow text-quiet", long ? "break-words" : "truncate")}>
                      <Rich
                        text={f.pair("{role}", "{column}")}
                        parts={{
                          role: <span className={col === null && !joined ? undefined : "font-medium text-ink"}>{t.check.roles[role]}</span>,
                          column:
                            col === null && !joined ? (
                              t.check.none
                            ) : (
                              <>
                                <span className="text-ink">{joined ? parts.map((p) => columns[p]?.label).join(" + ") : columns[col!]?.label}</span>
                                {some.length > 0 && f.list(["", ...some])}
                              </>
                            ),
                        }}
                      />
                    </p>
                    <Button variant="text" className="font-normal text-quiet" aria-label={f.pair(t.assume.edit, t.check.roles[role])} onClick={() => {
                      onEdit(role);
                      requestAnimationFrame(() => document.querySelector<HTMLElement>(`#col-${role} [role=combobox]`)?.focus());
                    }}>
                      {t.assume.edit}
                    </Button>
                  </div>
                )}
              </div>
              {joined && open && (
                <div className="grid pb-2">
                  {[...parts, null].slice(0, 6).map((p, i) => (
                    <Row key={i} label={p === null ? t.check.addColumn : t.check.joinedPart(i + 1)} note={p === null ? "" : (opened.samples[p] ?? []).join(", ")} quiet>
                      <Select className={cn("w-full", p === null && "text-quiet")} label={t.check.joinedPart(i + 1)} value={p === null ? NONE : String(p)} onChange={(v) => setPart(i, v)} options={[{ value: NONE, label: t.check.none }, ...columns]} />
                    </Row>
                  ))}
                </div>
              )}
              {role === "time" && dates?.unsure && (
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                  <p className="min-w-0 flex-1 basis-56 text-sm">{fill(t.check.datesUnsure, { example: dates.example })}</p>
                  <Segmented
                    label={fill(t.check.datesUnsure, { example: dates.example })}
                    value={monthFirst ? "month" : "day"}
                    onChange={(v) => change({ monthFirst: v === "month" })}
                    options={(["day", "month"] as const).map((v) => ({ value: v, label: t.check.dateFirst[v] }))}
                  />
                </div>
              )}
            </Fragment>
          );
        })}
      </div>
    </section>
  );
}

function Row({ label, note, loud, quiet, whole, children }: { label: string; note: string; loud?: boolean; quiet?: boolean; whole?: boolean; children: ReactNode }) {
  return (
    <div className={cn("grid min-h-14 grid-cols-[minmax(0,1fr)_minmax(0,210px)] items-center gap-4 py-1.5 max-sm:grid-cols-[minmax(0,1fr)_minmax(0,168px)]", quiet && "pl-4")}>
      <div className="min-w-0 text-sm">
        <span className={quiet ? "text-quiet" : "font-medium"}>{label}</span>
        {note && <span className={cn("block text-xs", loud ? "text-ink" : "text-quiet", whole ? "break-words" : loud ? "line-clamp-2" : "truncate")}>{note}</span>}
      </div>
      {children}
    </div>
  );
}

function Codes({ pattern, examples, fit }: { pattern: LocationPattern; examples: LocationPattern["examples"]; fit: ReturnType<typeof fitOfRows> }) {
  const { t, f } = useT();
  const { change, recut } = useStore.getState();
  const mode = pattern.split.mode;
  const longest = Math.max(1, ...examples.map((e) => e.tokens.length));
  const parts = Array.from({ length: Math.max(pattern.roles.length, longest) }, (_, i) => i);
  const lengths = (pattern.split.widths ?? examples[0]?.tokens.map((x) => x.length) ?? []).filter((n) => n > 0);
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const widths = (draft.match(/\d+/g) ?? []).map(Number).filter((n) => n > 0 && n < 20);
    setDraft(null);
    if (widths.length) void recut({ mode: "fixed", widths });
  };
  const setRole = (i: number, role: TokenRole) => {
    const roles = parts.map((k) => pattern.roles[k] ?? "ignore");
    // There is one bay. Giving it to another part takes it from this one.
    if (role === "bay") roles.forEach((r, k) => r === "bay" && (roles[k] = "ignore"));
    roles[i] = role;
    change({ pattern: { ...pattern, roles } });
  };

  return (
    <section id="codes">
      <h2 className={HEAD}>{t.check.codes}</h2>
      <p className="mt-1 text-sm text-quiet">
        {t.check.codesNote}
        {fit && f.gap + fill(t.check.fit, { share: f.percent(fit.share), codes: f.int(fit.codes), all: f.int(fit.all) })}
      </p>
      {/* On a phone each part has a line of its own: its examples, then what it means. */}
      <div className="mt-4 grid gap-y-1.5 sm:flex sm:flex-wrap sm:gap-x-3 sm:gap-y-6">
        {parts.map((i) => (
          <div key={i} className="max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_minmax(0,168px)] max-sm:items-center max-sm:gap-4 sm:w-[132px]">
            <div className="condensed flex gap-x-4 overflow-hidden text-lg sm:mb-3 sm:grid sm:gap-1 sm:text-xl">
              {examples.slice(0, 3).map((e) => (
                <span key={e.code} className={cn("truncate sm:min-h-[34px]", (pattern.roles[i] ?? "ignore") === "ignore" && "opacity-35")}>
                  {e.tokens[i] ?? ""}
                </span>
              ))}
            </div>
            <Select className="w-full" label={t.check.part(i + 1)} value={pattern.roles[i] ?? "ignore"} onChange={(v) => setRole(i, v as TokenRole)} options={TOKENS.map((r) => ({ value: r, label: t.check.tokens[r] }))} />
          </div>
        ))}
      </div>
      <div className="mt-5 grid">
        <p className="text-xs text-quiet">{t.check.split}</p>
        <Segmented
          label={t.check.split}
          value={mode}
          onChange={(m) => void recut(m === "fixed" ? { mode: m, widths: lengths } : { mode: m })}
          options={(["sep", "class", "fixed"] as const).map((m) => ({ value: m, label: t.check.splits[m] }))}
        />
        {mode === "fixed" && (
          <Field label={t.check.widths} note={t.check.widthsNote} htmlFor="widths" className="mt-2">
            <Input id="widths" className="w-36" inputMode="numeric" value={draft ?? lengths.join(", ")} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
          </Field>
        )}
      </div>
    </section>
  );
}

function Building({ floor, names, onChange }: { floor: FloorParams; names: string[]; onChange: (p: Partial<FloorParams>) => void }) {
  const { t, f } = useT();
  const w = "w-40 shrink-0";
  const door = [
    ...(["left", "middle", "right"] as const).map((v) => ({ value: v as string, label: t.check.doors[v] })),
    ...names.map((n, i) => ({ value: String(i), label: t.check.doorAisle(n) })),
  ];
  return (
    <section id="building">
      <h2 className={HEAD}>{t.check.building}</h2>
      <p className="mt-1 text-sm text-quiet">{t.check.buildingNote}</p>
      <div className="mt-4 grid gap-3.5">
        <Field label={t.check.bayLength}>
          <NumberField className={w} label={t.check.bayLength} unit={f.units.m} value={floor.bayLength} min={0.2} max={12} step={0.1} onChange={(bayLength) => onChange({ bayLength })} />
        </Field>
        <Field label={t.check.aislePitch} note={t.check.aislePitchNote}>
          <NumberField className={w} label={t.check.aislePitch} unit={f.units.m} value={floor.aislePitch} min={1} max={20} step={0.1} onChange={(aislePitch) => onChange({ aislePitch })} />
        </Field>
        <Field label={t.check.door}>
          <Select className={w} label={t.check.door} value={String(floor.depot)} onChange={(v) => onChange({ depot: v === "left" || v === "middle" || v === "right" ? v : Number(v) })} options={door} />
        </Field>
        <Toggle id="odd" label={t.check.oddEven} on={floor.oddEvenFacing} onChange={(oddEvenFacing) => onChange({ oddEvenFacing })} />
      </div>
    </section>
  );
}
