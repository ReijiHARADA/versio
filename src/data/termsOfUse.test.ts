import { describe, expect, it } from "vitest";
import { hasAcceptedTerms, markTermsAccepted, TERMS_VERSION } from "./termsOfUse";

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
    clear: () => map.clear(),
    key: () => null,
    get length() {
      return map.size;
    },
  };
}

describe("terms consent", () => {
  it("asks until the current version is accepted, and again after the terms change", () => {
    const storage = memoryStorage();
    expect(hasAcceptedTerms(storage)).toBe(false);
    markTermsAccepted(storage);
    expect(hasAcceptedTerms(storage)).toBe(true);
    storage.setItem("versio.termsAccepted", "2000-01-01");
    expect(hasAcceptedTerms(storage)).toBe(false);
    expect(TERMS_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
