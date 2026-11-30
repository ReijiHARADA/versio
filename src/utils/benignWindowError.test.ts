import { describe, expect, it } from "vitest";
import { isBenignWindowError } from "./benignWindowError";

describe("isBenignWindowError", () => {
  it("ignores ResizeObserver loop notices only", () => {
    expect(isBenignWindowError("ResizeObserver loop completed with undelivered notifications.")).toBe(true);
    expect(isBenignWindowError("ResizeObserver loop limit exceeded")).toBe(true);
    expect(isBenignWindowError("TypeError: x is undefined")).toBe(false);
    expect(isBenignWindowError(undefined)).toBe(false);
  });
});
