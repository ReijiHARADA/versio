import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getStorage, resetStorageForTests } from "../../data/runtime";
import {
  createInvokeTranslationCache,
  setNativeTranslationCache,
} from "../../data/sqlite/nativeTranslationCache";
import { moveTranslationCacheToNative } from "../../data/sqlite/moveTranslationCache";
import {
  MAX_BENCHMARK_ROWS,
  saveBenchmarkRow,
  saveTranslationCacheRow,
} from "../../data/repositories/settingsRepository";
import {
  clearTranslationCache,
  getCachedTranslation,
  restoreTranslationCache,
  saveTranslationCache,
} from "../../services/database";
import type { TranslationCacheEntry } from "../../services/translation/types";

/** In-memory stand-in for `translation_cache.rs`. */
function fakeNative() {
  const rows = new Map<string, TranslationCacheEntry>();
  let cleared = new Map<string, TranslationCacheEntry>();
  const id = (k: Pick<TranslationCacheEntry, "textHash" | "model" | "modelVersion" | "sourceLanguage" | "targetLanguage">) =>
    [k.textHash, k.model, k.modelVersion, k.sourceLanguage, k.targetLanguage].join("|");
  const cache = createInvokeTranslationCache(async <T,>(cmd: string, args?: Record<string, unknown>) => {
    if (cmd === "translation_cache_get") return (rows.get(id(args!.key as TranslationCacheEntry))?.translatedText ?? null) as T;
    if (cmd === "translation_cache_put") {
      for (const e of args!.entries as TranslationCacheEntry[]) rows.set(id(e), e);
      return undefined as T;
    }
    if (cmd === "translation_cache_clear") {
      cleared = new Map(rows);
      const n = rows.size;
      rows.clear();
      return n as T;
    }
    if (cmd === "translation_cache_restore") {
      let n = 0;
      for (const [k, v] of cleared) if (!rows.has(k)) {
        rows.set(k, v);
        n++;
      }
      cleared.clear();
      return n as T;
    }
    throw new Error(cmd);
  });
  return { cache, rows };
}

const key = { model: "plamo", modelVersion: "1", sourceLanguage: "en", targetLanguage: "ja" };

describe("native translation cache", () => {
  beforeEach(async () => {
    await resetStorageForTests();
    await getStorage();
  });
  afterEach(() => setNativeTranslationCache(null));

  it("saves and reads through the native cache, falling back to sql.js rows not moved yet", async () => {
    const { db } = await getStorage();
    saveTranslationCacheRow(db, "old", { ...key, translatedText: "旧" });
    const native = fakeNative();
    setNativeTranslationCache(native.cache);

    await saveTranslationCache("new", { ...key, translatedText: "新" });
    expect(native.rows.size).toBe(1);
    expect(await getCachedTranslation("new", "plamo", "1", "en", "ja")).toBe("新");
    expect(await getCachedTranslation("old", "plamo", "1", "en", "ja")).toBe("旧");
  });

  it("moves sql.js rows once and empties the table", async () => {
    const { db } = await getStorage();
    for (let i = 0; i < 1200; i++) saveTranslationCacheRow(db, `h${i}`, { ...key, translatedText: `訳${i}` });
    const native = fakeNative();
    setNativeTranslationCache(native.cache);

    expect(await moveTranslationCacheToNative(db)).toBe(1200);
    expect(native.rows.size).toBe(1200);
    expect(db.get("SELECT count(*) AS n FROM translation_cache")?.n).toBe(0);
    expect(await moveTranslationCacheToNative(db)).toBe(0);
  });

  it("undoes a clear without sending the cache to the page", async () => {
    const native = fakeNative();
    setNativeTranslationCache(native.cache);
    await saveTranslationCache("a", { ...key, translatedText: "あ" });

    const { count, snapshot } = await clearTranslationCache();
    expect(count).toBe(1);
    expect(snapshot).toEqual({ native: true, legacy: [] });
    expect(await getCachedTranslation("a", "plamo", "1", "en", "ja")).toBeNull();
    await restoreTranslationCache(snapshot);
    expect(await getCachedTranslation("a", "plamo", "1", "en", "ja")).toBe("あ");
  });

  it("keeps only the newest benchmark rows", async () => {
    const { db } = await getStorage();
    db.exec(
      "INSERT INTO papers (id, source_file_hash, processing_status, created_at, updated_at) VALUES ('p', 'h', 'ready', '', '')"
    );
    for (let i = 0; i < MAX_BENCHMARK_ROWS + 30; i++) {
      saveBenchmarkRow(db, {
        id: `b${i}`,
        paperId: "p",
        model: "plamo",
        modelVersion: "1",
        inputChars: 1,
        inputTokens: null,
        outputChars: 1,
        translationTimeMs: 1,
        charsPerSec: 1,
        tokensPerSec: null,
        timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
      });
    }
    expect(db.get("SELECT count(*) AS n FROM benchmarks")?.n).toBe(MAX_BENCHMARK_ROWS);
    expect(db.get("SELECT min(id) AS id FROM benchmarks WHERE id = 'b0'")?.id ?? null).toBeNull();
  });
});
