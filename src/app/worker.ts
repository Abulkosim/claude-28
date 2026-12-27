import * as reader from "./reader";
import { ReadFailure } from "./seam";

/** One call at a time from the page. Progress and the answer go back under the call's number. */
export interface Call {
  call: number;
  name: keyof typeof reader;
  args: unknown[];
}
export type Reply = { ready: true } | { call: number; at: unknown } | { call: number; value: unknown } | { call: number; error: string };

const say = (r: Reply) => postMessage(r);

addEventListener("message", async (e: MessageEvent<Call>) => {
  const { call, name, args } = e.data;
  try {
    const run = reader[name] as (...a: unknown[]) => unknown;
    say({ call, value: await run(...args, (at: unknown) => say({ call, at })) });
  } catch (err) {
    say({ call, error: err instanceof ReadFailure ? err.code : "unknown" });
  }
});
say({ ready: true });
