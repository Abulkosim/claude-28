import { beforeEach, describe, expect, it, vi } from "vitest";

/** The engine side by hand: each call waits until the test settles it. */
const calls = vi.hoisted(() => [] as { name: string; resolve(v: unknown): void; reject(e: Error): void }[]);
vi.mock("./data", async () => {
  const seam = await import("./seam");
  const wait = (name: string) => () => new Promise((resolve, reject) => calls.push({ name, resolve, reject }));
  return { ...seam, data: { openSample: wait("sample"), readFile: wait("read"), preview: wait("preview"), count: wait("count"), guessPattern: wait("guess"), stop: vi.fn() } };
});
vi.stubGlobal("scrollTo", () => {});
vi.stubGlobal("history", { pushState() {}, replaceState() {} });
vi.stubGlobal("location", { hash: "", pathname: "/", search: "" });

const { useStore } = await import("./store");
const { DEFAULT_PARAMS } = await import("../engine/types");
const s = () => useStore.getState();
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async (name: string, v: unknown) => {
  await vi.waitFor(() => expect(calls.some((c) => c.name === name)).toBe(true));
  calls.splice(calls.findIndex((c) => c.name === name), 1)[0].resolve(v);
  await tick();
};

const opened = (sample: boolean) => ({ id: sample ? "sample" : "file 1", sample, fileName: "a.csv", settings: { mapping: { loc: 1, time: 0 } } });
const preview = { doubts: [] as unknown[] };
const counted = (cartOrders = DEFAULT_PARAMS.cartOrders) => ({ opened: opened(true), settings: {}, input: { params: { ...DEFAULT_PARAMS, cartOrders } } });
const file = (name = "big.csv") => new File(["x"], name);

beforeEach(() => {
  calls.length = 0;
  useStore.setState({ ...useStore.getInitialState() }, true);
});

const loadSample = async () => {
  void s().openSample();
  await settle("sample", opened(true));
  await settle("preview", preview);
  await settle("count", counted());
};

describe("a file opened while the carts are recounted", () => {
  it("leaves the last result with its own limits", async () => {
    await loadSample();
    s().setParams({ cartOrders: 5 });
    expect(s()).toMatchObject({ recounting: true, params: { cartOrders: 5 } });
    void s().openFile(file());
    s().cancel();
    expect(s()).toMatchObject({ screen: "verdict", recounting: false, params: { cartOrders: 4 } });
    await new Promise((r) => setTimeout(r, 400));
    expect(calls.filter((c) => c.name === "count")).toHaveLength(0);
  });
});

describe("cancel", () => {
  it("before the first sample is counted, goes on to the sample", async () => {
    void s().start();
    void s().openFile(file());
    s().cancel();
    expect(s().work.file).toBeNull();
    await settle("sample", "too late");
    await settle("sample", opened(true));
    await settle("preview", preview);
    await settle("count", counted());
    expect(s().screen).toBe("verdict");
  });
  it("in the middle of a count, goes back to the reading", async () => {
    await loadSample();
    void s().openFile(file());
    await settle("read", opened(false));
    await settle("preview", preview);
    void s().count();
    expect(s().screen).toBe("work");
    s().cancel();
    expect(s().screen).toBe("check");
  });
  it("the name of the app always leads to a verdict", async () => {
    await loadSample();
    void s().openFile(file());
    s().home();
    expect(s().screen).toBe("verdict");
    await settle("read", opened(false));
    expect(s().screen).toBe("verdict");
  });
});

describe("doubts", () => {
  it("hold the count until the person says so", async () => {
    await loadSample();
    void s().openFile(file());
    await settle("read", opened(false));
    await settle("preview", { doubts: [{ kind: "x", level: "stop" }, { kind: "y", level: "warn" }] });
    void s().count();
    expect(s().screen).toBe("check");
    void s().count(true);
    expect(s().screen).toBe("work");
  });
});

it("says that only the first of several files was opened", () => {
  void s().openFile(file("one.csv"), true);
  expect(s().notice).toEqual({ kind: "onlyFirst", file: "one.csv" });
});

describe("the report shortcut", () => {
  it("works where the button is, and nowhere else", async () => {
    await loadSample();
    s().toggleReport();
    expect(s().screen).toBe("report");
    s().toggleReport();
    expect(s().screen).toBe("verdict");
    void s().openFile(file());
    await settle("read", opened(false));
    await settle("preview", preview);
    s().toggleReport();
    expect(s().screen).toBe("check");
  });
});

it("goes back to its own guess at the trips when a column they rest on changes", async () => {
  await loadSample();
  const mapping = { loc: 1, time: 0, tour: 2, order: 3, picker: 4, qty: 5 };
  useStore.setState({ settings: { mapping, trips: { rule: "pauses", gapMin: 9 } } as never });
  s().change({ mapping: { ...mapping, qty: null } as never });
  expect(s().settings!.trips).toEqual({ rule: "pauses", gapMin: 9 });
  s().change({ mapping: { ...mapping, tour: null } as never });
  expect(s().settings!.trips).toEqual({ rule: "auto" });
});
