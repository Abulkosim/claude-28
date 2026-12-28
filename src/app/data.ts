/**
 * The one seam between the screens and the engine. Screens import from here
 * and nowhere else.
 *
 * Reading and counting run in a worker, which keeps the parsed file; only what
 * a screen draws comes back. The drawing is prepared here, because a Shift
 * holds functions and can't be sent.
 */
import type { AuditParams, ColumnMapping, LocationPattern } from "../engine/types";
import { buildShift, type Shift } from "../floor";
import { ReadFailure, Stopped, type Counted, type OnWork, type Opened, type Preview, type ReadCode, type Settings, type Source, type Tally } from "./seam";
// Inline, so it starts from a blob. In a sandboxed frame the page has no origin of its own and may not load a worker from a file.
import Reader from "./worker?worker&inline";
import type { Reply } from "./worker";

export { Floor, renderStill, useReplay, type FloorLabels, type Mark, type Shift } from "../floor";
export * from "./seam";

type Name = "open" | "guess" | "preview" | "count";
interface Engine {
  call(name: Name, args: unknown[], onWork: OnWork): Promise<unknown>;
  stop(): void;
}

/** The same code on the page itself, for places that block workers. The page stands still while it counts. */
async function onPage(): Promise<Engine> {
  const reader = await import("./reader");
  return {
    async call(name, args, onWork) {
      // Let the page paint what it is about to do.
      await new Promise((r) => setTimeout(r, 30));
      return (reader[name] as (...a: unknown[]) => unknown)(...args, onWork);
    },
    stop() {},
  };
}

function inWorker(): Promise<Engine> {
  return new Promise((resolve, reject) => {
    const worker = new Reader();
    const waiting = new Map<number, { resolve(v: unknown): void; reject(e: Error): void; onWork: OnWork }>();
    let last = 0;
    const end = (e: Error) => {
      clearTimeout(slow);
      worker.terminate();
      for (const w of waiting.values()) w.reject(e);
      waiting.clear();
      reject(e);
    };
    // Some hosts neither start a worker nor say that they won't.
    const slow = setTimeout(() => end(new Error("no worker")), 8000);
    worker.onerror = (e) => {
      e.preventDefault();
      if (ready) engine = null;
      end(new Error("worker failed"));
    };
    let ready = false;
    worker.onmessage = ({ data: r }: MessageEvent<Reply>) => {
      if ("ready" in r) {
        clearTimeout(slow);
        ready = true;
        return resolve({
          call: (name, args, onWork) =>
            new Promise((resolve, reject) => {
              waiting.set(++last, { resolve, reject, onWork });
              worker.postMessage({ call: last, name, args });
            }),
          stop: () => end(new Stopped()),
        });
      }
      const w = waiting.get(r.call);
      if (!w) return;
      if ("at" in r) return w.onWork(r.at as Parameters<OnWork>[0]);
      waiting.delete(r.call);
      if ("error" in r) w.reject(r.error === "unknown" ? new Error(r.error) : new ReadFailure(r.error as ReadCode));
      else w.resolve(r.value);
    };
  });
}

let engine: Promise<Engine> | null = null;
let blocked = false;
/** Calls under way, and how many of them are counts. */
let running = 0;
let counting = 0;

function start(): Promise<Engine> {
  if (blocked) return onPage();
  return inWorker().catch(() => {
    blocked = true;
    return onPage();
  });
}

/** Drops the worker with everything it is doing. The next call starts a new one, which reads the file again. */
function stop() {
  if (!running) return;
  const old = engine;
  engine = null;
  counting = running = 0;
  void old?.then((e) => e.stop());
}

async function ask<T>(name: Name, args: unknown[], onWork: OnWork = () => {}): Promise<T> {
  // A count can take 20 seconds. Whatever is asked for next is more wanted, so the count gives way.
  if (counting) stop();
  const mine = (engine ??= start());
  running++;
  if (name === "count") counting++;
  try {
    return (await (await mine).call(name, args, onWork)) as T;
  } finally {
    if (mine === engine) {
      running--;
      if (name === "count") counting = 0;
    }
  }
}

const SAMPLE = "sample";
const files = new Map<string, File>();
const sheets = new Map<string, string[]>();
let opens = 0;
const sourceOf = (id: string): Source => ({ id, file: files.get(id) ?? null, sheet: sheets.get(id) });

export const data = {
  openSample: (): Promise<Opened> => ask("open", [sourceOf(SAMPLE)]),

  /** Rejects with ReadFailure. */
  readFile(file: File, onWork: OnWork): Promise<Opened> {
    const id = `file ${++opens}`;
    files.set(id, file);
    return ask("open", [sourceOf(id)], onWork);
  },

  /** The same workbook, other sheets of it. */
  openSheets(from: Opened, chosen: string[], onWork: OnWork): Promise<Opened> {
    const id = `file ${++opens}`;
    files.set(id, files.get(from.id)!);
    sheets.set(id, chosen);
    return ask("open", [sourceOf(id)], onWork);
  },

  /** A fresh guess at the code pattern: after the location column changes, or for another way of cutting. */
  guessPattern: (id: string, mapping: ColumnMapping, split?: LocationPattern["split"]): Promise<LocationPattern> => ask("guess", [sourceOf(id), mapping, split]),

  preview: (id: string, settings: Settings): Promise<Preview> => ask("preview", [sourceOf(id), settings]),

  /** The whole count. With `shift`, the drawing is kept: new cart or swap limits don't change the walk. */
  async count(opened: Opened, settings: Settings, params: AuditParams, onWork: OnWork, shift?: Shift): Promise<Counted> {
    const tally = await ask<Tally>("count", [sourceOf(opened.id), settings, params], onWork);
    return { ...tally, opened, shift: shift ?? buildShift(tally.input, tally.result) };
  },

  /** Calls off whatever is running. It rejects with Stopped. */
  stop,
};
