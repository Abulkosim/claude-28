import "@fontsource-variable/roboto-flex";
import { useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { buildShift, Floor, renderStill, useReplay, type FloorLabels, type Mark } from "../index";
import { project } from "../project";
import { drawScene } from "../scene";
import { THEMES } from "../theme";
import { Bands } from "../bands";
import { CASES, makeCase } from "./data";
import { realCase } from "./real";

// Query: ?case=real|sample|sixty|heavy|small &view=walked|best &t=0..1 &trip=n &theme=day|night|both
//        &mode=shift|layout|still|bench &play=1 &swap=1 &tint=1 &max=560
const q = new URLSearchParams(location.search);
const theme = q.get("theme") ?? "day";
if (theme !== "both") document.documentElement.dataset.theme = theme;

const labels: FloorLabels = {
  door: q.get("door") ?? "Door",
  aisle: "Aisle",
  aisleMetres: (name, m, extra) =>
    `Aisle ${name}: walked ${km(m)} km${extra >= 50 ? `, ${km(extra)} km more than the best order needs` : ""}`,
  crossMetres: (i, m, extra) =>
    `${i === 0 ? "Front cross aisle" : i === shift.layout.crossAisles.length - 1 ? "Back cross aisle" : `Cross aisle ${i + 1}`}: walked ${km(m)} km${extra >= 50 ? `, ${km(extra)} km more than the best order needs` : ""}`,
  timesWalkedExtra: (n, extra) => `walked ${n.toLocaleString("en")} times, ${extra} more than the best order needs`,
  timesWalked: (n) => `walked ${n.toLocaleString("en")} ${n === 1 ? "time" : "times"}`,
};
const name = q.get("case") ?? "real";
const made = name === "real" ? await realCase() : makeCase(CASES[name]);
const t0 = performance.now();
const shift = buildShift(made.input, made.result);
const buildMs = performance.now() - t0;
const km = (m: number) => (m / 1000).toFixed(1);
// ?swap=1 marks two stops the way the app shows a swap: a busy one far from the door and a quiet one near it.
const byDoor = (s: { aisle: number; y: number }) => Math.abs(s.aisle - shift.layout.depotAisle) * shift.layout.aislePitch + s.y;
const code = (s: { aisle: number; y: number }) => Object.entries(made.input.stops).find(([, o]) => o.aisle === s.aisle && o.y === s.y)?.[0];
const swapEnds = () => {
  const far = shift.visits.toSorted((a, b) => b.picks * byDoor(b) - a.picks * byDoor(a))[0];
  const near = shift.visits.toSorted((a, b) => a.picks * 40 + byDoor(a) - b.picks * 40 - byDoor(b))[0];
  return [far, near].map((stop, i): Mark => ({ stop, label: code(stop), tone: i ? "tape" : "ink" }));
};
const marks = q.has("swap") ? swapEnds() : undefined;
const size = {
  tint: q.has("tint"),
  maxHeight: q.has("max") ? Number(q.get("max")) : undefined,
  onSize: (s: { width: number; height: number }) => Object.assign(window, { floorSizes: [...((window as { floorSizes?: object[] }).floorSizes ?? []), s] }),
};
const num: React.CSSProperties = { fontVariantNumeric: "tabular-nums" };

function Player() {
  const clock = useReplay(shift, { autoplay: q.get("play") === "1" });
  const [view, setView] = useState<"walked" | "best">((q.get("view") as "best") ?? "walked");
  const [trip, setTrip] = useState<number | null>(q.has("trip") ? Number(q.get("trip")) : null);
  const [touched, setTouched] = useState(q.get("play") === "1");
  const start = q.has("t") ? shift.span[0] + Number(q.get("t")) * (shift.span[1] - shift.span[0]) : null;
  const time = touched ? clock.time : (start ?? clock.time);
  const m = shift.metresAt(time);
  const use = (fn: () => void) => () => {
    setTouched(true);
    fn();
  };
  return (
    <>
      <div style={{ display: "flex", gap: 20, alignItems: "baseline", flexWrap: "wrap", marginBottom: 14, ...num }}>
        <span>walked {km(m.walked)} km</span>
        <span>wasted {km(m.wasted)} km</span>
        <button id="view" onClick={() => setView(view === "walked" ? "best" : "walked")}>{view}</button>
        <button id="play" onClick={use(clock.toggle)}>{clock.playing ? "Pause" : "Play"}</button>
        <input
          type="range" min={shift.span[0]} max={shift.span[1]} value={time} style={{ flex: 1 }}
          onChange={(e) => { setTouched(true); clock.pause(); clock.seek(Number(e.target.value)); }}
        />
        <span>{new Date(time).toISOString().slice(11, 16)}</span>
        <label>trip <input id="trip" style={{ width: 60 }} value={trip ?? ""} onChange={(e) => setTrip(e.target.value === "" ? null : Number(e.target.value))} /></label>
      </div>
      <Floor shift={shift} aisleNames={made.aisleNames} view={view} time={time} selectedTour={trip} labels={labels} marks={marks} marksLinked {...size} />
    </>
  );
}

function Bench() {
  const [out, setOut] = useState("");
  const run = async () => {
    const lines = [`${name}: ${made.input.picks.length} picks, ${made.input.tours.length} trips, ${shift.walked.n} runs`, `buildShift ${buildMs.toFixed(0)} ms`];
    const p = project(shift.layout, 1200, 2, { nameWidth: 20 });
    const t = performance.now();
    const bands = new Bands(shift);
    lines.push(`new Bands ${(performance.now() - t).toFixed(1)} ms`);
    const canvas = document.createElement("canvas");
    canvas.width = p.w;
    canvas.height = p.h;
    const ctx = canvas.getContext("2d")!;
    const med = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1].toFixed(2);
    const worst = (a: number[]) => Math.max(...a).toFixed(2);
    const all = (label: string, times: (i: number) => number, n = 120) => {
      const expose: number[] = [];
      const draw: number[] = [];
      for (let i = 0; i < n; i++) {
        const a = performance.now();
        const drawn = bands.at(times(i), 0, p);
        const b = performance.now();
        drawScene(ctx, { p, theme: THEMES.day, text: { door: "Door", aisleNames: made.aisleNames, font: "sans-serif" }, hover: null, shift, bands: drawn, view: "walked", focus: 0, mix: 0, reveal: 1, trip: null, time: times(i) });
        const c = performance.now();
        expose.push(b - a);
        draw.push(c - b);
      }
      const sum = expose.map((e, i) => e + draw[i]);
      lines.push(`${label}: frame ${med(sum.slice())} ms median, ${worst(sum)} worst (bands ${med(expose)}, canvas ${med(draw)})`);
    };
    const [a, b] = shift.span;
    all("warm-up", () => b);
    all("full exposure", () => b);
    all("replay", (i) => a + ((b - a) * i) / 1200 + (b - a) * 0.4);
    all("scrub anywhere", (i) => a + (b - a) * ((i * 0.618) % 1));
    // How long until the pixels are really there, raster included.
    const real: number[] = [];
    for (let i = 0; i < 20; i++) {
      const s = performance.now();
      const drawn = bands.at(b, 0, p);
      drawScene(ctx, { p, theme: THEMES.day, text: { door: "Door", aisleNames: made.aisleNames, font: "sans-serif" }, hover: null, shift, bands: drawn, view: "walked", focus: 0, mix: 0, reveal: 1, trip: null, time: null });
      ctx.getImageData(0, 0, 1, 1);
      real.push(performance.now() - s);
    }
    lines.push(`read back after each frame: ${med(real)} ms median`);
    setOut(lines.join("\n"));
  };
  return <><button id="bench" onClick={run}>Run</button><pre id="out">{out}</pre></>;
}

function Body() {
  const mode = q.get("mode") ?? "shift";
  const stops = useMemo(() => Object.values(made.input.stops), []);
  if (mode === "bench") return <Bench />;
  if (mode === "layout") return <Floor layout={made.input.layout} stops={stops} aisleNames={made.aisleNames} labels={labels} marks={marks} marksLinked />;
  if (mode === "still") {
    return (["walked", "best"] as const).map((view) => (
      <img key={view} width="100%" alt="" src={renderStill(shift, { view, width: 1000, theme: "day", aisleNames: made.aisleNames, labels })} />
    ));
  }
  return <Player />;
}

const page: React.CSSProperties = { padding: "24px clamp(16px, 5vw, 72px) 40px", background: "var(--floor)", color: "var(--ink)" };
// Other files change under this page all the time; keep one root across hot updates.
const hot = window as { floorRoot?: ReturnType<typeof createRoot> };
hot.floorRoot ??= createRoot(document.getElementById("root")!);
hot.floorRoot.render(
  theme === "both" ? (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr" }}>
      {["day", "night"].map((t) => (
        <div key={t} data-theme={t} style={{ ...page, padding: 24 }}><Body /></div>
      ))}
    </div>
  ) : (
    <div style={page}><Body /></div>
  ),
);
