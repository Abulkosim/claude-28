import { Fragment, useEffect, useState, type ReactNode } from "react";
import type { ColumnMapping, FloorParams, LocationPattern, Role, TokenRole } from "../../engine/types";
import { hasDates, hasLocation, type Dates, type Opened, type Preview, type Settings } from "../data";
import { fill, useT } from "../i18n";
import { useKeys } from "../keys";
import { useStore } from "../store";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { Input } from "../ui/input";
import { NumberField } from "../ui/number-field";
import { Select } from "../ui/select";
import { Switch } from "../ui/switch";
import { Segmented } from "../ui/toggle-group";
import { Field, Plan } from "./parts";
import { Skipped } from "./skipped";

const ROLES: Role[] = ["time", "date", "loc", "picker", "order", "tour", "sku", "qty"];
const TOKENS: TokenRole[] = ["zone", "aisle", "bay", "level", "slot", "ignore"];
const NONE = "none";
const JOINED = "joined";
const SURE = 0.6;
const HEAD = "condensed text-lg";

export function Check({ opened, settings, preview }: { opened: Opened; settings: Settings; preview: Preview | null }) {
  const { t, f } = useT();
  const { change, count, show } = useStore.getState();
  const counted = useStore((s) => s.counted);
  const { mapping, pattern, floor } = settings;

  const names = preview?.floor.aisleNames ?? [];
  const locations = preview ? Object.keys(preview.floor.stops).length : 0;
  const parts = pattern.roles;
  const modelled = !preview || (locations > 0 && preview.floor.layout.aisles > 1);
  const problem =
    mapping.time === null
      ? t.check.needTime
      : !hasLocation(mapping)
        ? t.check.needLoc
        : !modelled || !parts.includes("aisle") || parts.filter((r) => r === "bay").length !== 1
          ? t.check.needAisle
          : preview && preview.picks === 0
            ? t.check.noPicks
            : null;
  const shape = (p: Partial<FloorParams>) => change({ floor: { ...floor, ...p } });
  const when = (ms: number) => (hasDates(ms) ? f.dateTime(ms) : f.time(ms));
  const readAs = ({ order, sep }: Dates) => (order === "none" ? t.check.datesNone : order ? fill(t.check.dates, { order: order.map((o) => t.check.dateParts[o]).join(sep) }) : "");
  const ready = !problem && preview !== null;
  // Enter can come before the first preview does. It is kept, not lost.
  const [asked, setAsked] = useState(false);
  const go = () => (ready ? void count() : setAsked(!preview));
  useEffect(() => {
    if (!asked || !preview) return;
    setAsked(false);
    if (ready) void count();
  }, [asked, preview, ready, count]);
  useKeys({ Enter: go });

  return (
    <main className="page-x animate-appear pb-40 pt-6 sm:pt-7">
      <h1 className="condensed text-2xl">{t.check.title}</h1>
      <p className="mt-1.5 break-words text-base text-quiet">
        {opened.fileName}, {t.check.rows(opened.rows)}
      </p>

      <div className="mt-10 grid gap-x-20 gap-y-14 lg:grid-cols-[minmax(0,500px)_minmax(0,1fr)]">
        <div className="grid min-w-0 content-start gap-14">
          <Columns opened={opened} mapping={mapping} preview={preview} onChange={(m) => change({ mapping: m })} />
          <Codes pattern={pattern} examples={preview?.pattern.examples ?? pattern.examples} fit={preview?.pattern.fit ?? pattern.fit} />
          <Building floor={floor} names={names} onChange={shape} />
          {preview && modelled && (
            <section>
              <h2 className={HEAD}>{t.check.skipped}</h2>
              <div className="mt-2 text-sm">
                <Skipped issues={preview.issues} unknown={preview.floor.unknown} />
              </div>
            </section>
          )}
        </div>

        <div className="min-w-0 max-lg:order-first">
          <div className="lg:sticky lg:top-8">
            <h2 className={HEAD}>{t.check.floor}</h2>
            <p className="mt-1 min-h-[21px] text-sm text-quiet">{preview && modelled && t.check.floorSize(preview.floor.layout.aisles, preview.floor.bays, locations)}</p>
            <div className="mt-4 border-y border-rule py-3">
              <p className="text-sm text-quiet">{t.check.floorNote}</p>
              <div className="mt-1.5 grid gap-x-10 gap-y-1.5 xl:grid-cols-2">
                <Field label={t.check.paired} note={t.check.pairedNote} htmlFor="paired">
                  <Switch id="paired" checked={floor.pairedRacks} onCheckedChange={(pairedRacks) => shape({ pairedRacks })} />
                </Field>
                <Field label={t.check.cross} note={floor.crossEvery === null ? undefined : t.check.crossEvery(floor.crossEvery)} htmlFor="cross">
                  <span className="flex items-center gap-3">
                    {floor.crossEvery !== null && (
                      <NumberField className="w-28 shrink-0" label={t.check.crossEvery(floor.crossEvery)} value={floor.crossEvery} min={2} max={200} step={1} onChange={(v) => shape({ crossEvery: Math.round(v) })} />
                    )}
                    {/* Half way down is the usual place. */}
                    <Switch id="cross" checked={floor.crossEvery !== null} onCheckedChange={(on) => shape({ crossEvery: on ? Math.max(2, Math.round((preview?.floor.bays ?? 30) / 2)) : null })} />
                  </span>
                </Field>
              </div>
            </div>
            {preview && modelled ? (
              <Plan floor={preview.floor} className="mt-4 w-full" />
            ) : (
              <div className="mt-4 flex min-h-[280px] w-full items-center bg-rack/40 p-6 sm:aspect-[2/1] sm:p-10">
                {!modelled && <p className="max-w-[46ch] text-base">{t.check.noFloor}</p>}
              </div>
            )}
            <div className="mt-4 text-sm">
              {preview?.span && (
                <p className="text-quiet">
                  {fill(t.check.firstLast, { first: when(preview.span[0]), last: when(preview.span[1]) })}
                  {f.gap}
                  {readAs(preview.dates)}
                </p>
              )}
              {preview && mapping.tour === null && mapping.order === null && <p className="mt-1">{t.check.gaps}</p>}
            </div>
          </div>
        </div>
      </div>

      {/* Always in reach: if the guess is right, this is the only thing to press. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-rule bg-floor">
        <div className="page-x mx-auto flex max-w-[1560px] flex-wrap items-center justify-end gap-x-3 gap-y-2 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
          <p className={cn("min-w-0 grow text-sm max-sm:basis-full", problem ? "text-ink" : "text-quiet")} role="status">
            {problem ?? (preview && t.check.picks(preview.picks, preview.tours))}
          </p>
          <div className="flex min-w-0 gap-2 max-sm:w-full">
            {counted && (
              <Button variant="ghost" size="lg" className="max-sm:px-3" onClick={() => show("verdict")}>
                {t.ui.cancel}
              </Button>
            )}
            <Button variant="primary" size="lg" onClick={go} disabled={!ready} className="max-sm:grow">
              {t.check.go}
            </Button>
          </div>
        </div>
      </div>
    </main>
  );
}

function Columns({ opened, mapping, preview, onChange }: { opened: Opened; mapping: ColumnMapping; preview: Preview | null; onChange: (m: ColumnMapping) => void }) {
  const { t } = useT();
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

  return (
    <section>
      <h2 className={HEAD}>{t.check.columns}</h2>
      <div className="mt-3 grid">
        {ROLES.map((role) => {
          const col = mapping[role];
          const joined = role === "loc" && parts !== undefined;
          const missing = role === "loc" ? !hasLocation(mapping) : role === "time" && col === null;
          const unsure = !missing && (opened.confidence[role] ?? 1) < SURE && guessed[role] === col && (!joined || guessed.locParts === parts);
          const seen = joined ? (preview?.pattern.examples ?? []).slice(0, 3).map((e) => e.code) : col === null ? [] : (opened.samples[col] ?? []);
          const note = missing ? t.check.needed : [...(unsure ? [t.check.unsure] : []), ...seen].join(", ");
          const options = [{ value: NONE, label: t.check.none }, ...(role === "loc" ? [{ value: JOINED, label: t.check.joined }] : []), ...columns];
          return (
            <Fragment key={role}>
              <Row label={t.check.roles[role]} note={note} loud={unsure || missing}>
                <Select className={cn("w-full", col === null && !joined && "text-quiet")} label={t.check.roles[role]} value={joined ? JOINED : col === null ? NONE : String(col)} onChange={(v) => pick(role, v)} options={options} />
              </Row>
              {joined && (
                <div className="grid pb-2">
                  {[...parts, null].slice(0, 6).map((p, i) => (
                    <Row key={i} label={p === null ? t.check.addColumn : t.check.joinedPart(i + 1)} note={p === null ? "" : (opened.samples[p] ?? []).join(", ")} quiet>
                      <Select className={cn("w-full", p === null && "text-quiet")} label={t.check.joinedPart(i + 1)} value={p === null ? NONE : String(p)} onChange={(v) => setPart(i, v)} options={[{ value: NONE, label: t.check.none }, ...columns]} />
                    </Row>
                  ))}
                </div>
              )}
              {role === "time" && dates?.unsure && (
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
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

function Row({ label, note, loud, quiet, children }: { label: string; note: string; loud?: boolean; quiet?: boolean; children: ReactNode }) {
  return (
    <div className={cn("grid min-h-14 grid-cols-[minmax(0,1fr)_minmax(0,210px)] items-center gap-4 py-1.5 max-sm:grid-cols-[minmax(0,1fr)_minmax(0,168px)]", quiet && "pl-4")}>
      <div className="min-w-0 text-sm">
        <span className={quiet ? "text-quiet" : "font-medium"}>{label}</span>
        {note && <span className={cn("block text-xs", loud ? "line-clamp-2 text-ink" : "truncate text-quiet")}>{note}</span>}
      </div>
      {children}
    </div>
  );
}

function Codes({ pattern, examples, fit }: { pattern: LocationPattern; examples: LocationPattern["examples"]; fit: number }) {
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
    <section>
      <h2 className={HEAD}>{t.check.codes}</h2>
      <p className="mt-1 text-sm text-quiet">
        {t.check.codesNote} {fill(t.check.fit, { share: f.percent(fit) })}
      </p>
      <div className="mt-5 flex flex-wrap gap-x-3 gap-y-6">
        {parts.map((i) => (
          <div key={i} className="w-[112px] max-sm:w-[calc((100%-24px)/3)]">
            <div className="condensed mb-3 grid gap-1 text-xl">
              {examples.slice(0, 3).map((e) => (
                <span key={e.code} className={cn("min-h-[34px] truncate", (pattern.roles[i] ?? "ignore") === "ignore" && "opacity-35")}>
                  {e.tokens[i] ?? ""}
                </span>
              ))}
            </div>
            <Select className="w-full" label={t.check.part(i + 1)} value={pattern.roles[i] ?? "ignore"} onChange={(v) => setRole(i, v as TokenRole)} options={TOKENS.map((r) => ({ value: r, label: t.check.tokens[r] }))} />
          </div>
        ))}
      </div>
      <div className="mt-5 grid gap-2">
        <p className="text-xs text-quiet">{t.check.split}</p>
        <Segmented
          label={t.check.split}
          stack
          className="justify-self-start max-sm:justify-self-stretch"
          value={mode}
          onChange={(m) => void recut(m === "fixed" ? { mode: m, widths: lengths } : { mode: m })}
          options={(["sep", "class", "fixed"] as const).map((m) => ({ value: m, label: t.check.splits[m] }))}
        />
        {mode === "fixed" && (
          <Field label={t.check.widths} htmlFor="widths">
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
    <section>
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
        <Field label={t.check.oddEven} htmlFor="odd">
          <Switch id="odd" checked={floor.oddEvenFacing} onCheckedChange={(oddEvenFacing) => onChange({ oddEvenFacing })} />
        </Field>
      </div>
    </section>
  );
}
