import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_TOASTS, showToast, useToastStore } from "./toastStore";

const messages = () => useToastStore.getState().toasts.map((toast) => toast.message);

describe("toast stack", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    for (const { id } of useToastStore.getState().toasts) useToastStore.getState().dismissToast(id);
    vi.useRealTimers();
  });

  it("keeps the newest in front and pushes the oldest off, committing its expire", () => {
    const expired = vi.fn();
    showToast({ kind: "info", message: "a", onExpire: expired });
    for (let i = 1; i < MAX_TOASTS; i++) showToast({ kind: "info", message: `b${i}` });
    expect(messages()[0]).toBe(`b${MAX_TOASTS - 1}`);
    expect(expired).not.toHaveBeenCalled();
    showToast({ kind: "info", message: "c" });
    expect(messages()).toHaveLength(MAX_TOASTS);
    expect(messages()).not.toContain("a");
    expect(expired).toHaveBeenCalledOnce();
  });

  it("cycles: a toast behind comes forward, the front goes to the back", () => {
    showToast({ kind: "info", message: "old" });
    showToast({ kind: "info", message: "new" });
    const [front, back] = useToastStore.getState().toasts;
    useToastStore.getState().cycleToast(back.id);
    expect(messages()).toEqual(["old", "new"]);
    useToastStore.getState().cycleToast(back.id);
    expect(messages()).toEqual(["new", "old"]);
    expect(front.message).toBe("new");
  });

  it("holds timers while paused", () => {
    showToast({ kind: "info", message: "x" });
    useToastStore.getState().setPaused(true);
    vi.advanceTimersByTime(10_000);
    expect(messages()).toEqual(["x"]);
    useToastStore.getState().setPaused(false);
    vi.advanceTimersByTime(4000);
    expect(messages()).toEqual([]);
  });
});
