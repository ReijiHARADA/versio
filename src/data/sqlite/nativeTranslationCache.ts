import type { TranslationCacheEntry } from "../../services/translation/types";

/**
 * Translation cache in the desktop app's native SQLite file
 * (`src-tauri/src/translation_cache.rs`). In sql.js it cost ~94 KB per paper of
 * memory and of every library.sqlite write
 * (docs/research/library-scale-bench-2026-11.md). The browser build and tests
 * keep the sql.js `translation_cache` table.
 */
export type TranslationCacheKey = Pick<
  TranslationCacheEntry,
  "textHash" | "model" | "modelVersion" | "sourceLanguage" | "targetLanguage"
>;

export type NativeTranslationCache = {
  get(key: TranslationCacheKey): Promise<string | null>;
  put(entries: TranslationCacheEntry[]): Promise<void>;
  /** One model's rows, or all rows (undoable with `restore`) when `model` is omitted. */
  clear(model?: string): Promise<number>;
  restore(): Promise<number>;
};

let active: NativeTranslationCache | null = null;

export function nativeTranslationCache(): NativeTranslationCache | null {
  return active;
}

export function setNativeTranslationCache(cache: NativeTranslationCache | null): void {
  active = cache;
}

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

export function createInvokeTranslationCache(invoke: Invoke): NativeTranslationCache {
  return {
    get: async (key) => (await invoke<string | null>("translation_cache_get", { key })) ?? null,
    put: (entries) => invoke("translation_cache_put", { entries }),
    clear: (model) => invoke<number>("translation_cache_clear", { model: model ?? null }),
    restore: () => invoke<number>("translation_cache_restore"),
  };
}

export function createTauriTranslationCache(): NativeTranslationCache {
  return createInvokeTranslationCache(async (cmd, args) => {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke(cmd, args);
  });
}
