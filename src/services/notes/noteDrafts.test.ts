import { beforeEach, describe, expect, it } from "vitest";
import { clearNoteDraft, readNoteDraft, writeNoteDraft } from "./noteDrafts";

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
}

describe("note drafts", () => {
  beforeEach(() => {
    (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
  });

  it("keeps an unsaved edit with the revision it was based on until cleared", () => {
    expect(readNoteDraft("notion:a")).toBeNull();
    writeNoteDraft("notion:a", "本文 [offline]", "rev-1");
    expect(readNoteDraft("notion:a")).toMatchObject({ text: "本文 [offline]", baseRevision: "rev-1" });
    expect(readNoteDraft("notion:b")).toBeNull();
    clearNoteDraft("notion:a");
    expect(readNoteDraft("notion:a")).toBeNull();
  });

  it("ignores a broken entry", () => {
    globalThis.localStorage.setItem("versio.noteDraft:x", "{oops");
    expect(readNoteDraft("x")).toBeNull();
  });
});
