import { describe, expect, it, vi } from "vitest";
import { copyText } from "./copy";

const no = () => Promise.reject(new Error("blocked"));

describe("copying", () => {
  it("is done once the clipboard has it", async () => {
    const byHand = vi.fn();
    expect(await copyText("a", { write: () => Promise.resolve(), byHand })).toBe(true);
    expect(byHand).not.toHaveBeenCalled();
  });
  it("tries the old way when the clipboard is blocked", async () => {
    expect(await copyText("a", { write: no, byHand: () => true })).toBe(true);
  });
  it("never says it worked when neither did", async () => {
    expect(await copyText("a", { write: no, byHand: () => false })).toBe(false);
    expect(await copyText("a", { write: undefined, byHand: () => { throw new Error("no"); } })).toBe(false);
  });
});
