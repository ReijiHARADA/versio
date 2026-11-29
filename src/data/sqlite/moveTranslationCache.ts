import type { SqliteClient } from "./client";
import { nativeTranslationCache } from "./nativeTranslationCache";
import { listTranslationCacheRows } from "../repositories/settingsRepository";

const BATCH = 500;

/**
 * One-time move of sql.js `translation_cache` rows into the native cache
 * (desktop app only), then empties the sql.js table and VACUUMs so
 * library.sqlite shrinks. Returns the number of rows moved.
 */
export async function moveTranslationCacheToNative(db: SqliteClient): Promise<number> {
  const native = nativeTranslationCache();
  if (!native) return 0;
  const rows = listTranslationCacheRows(db);
  if (rows.length === 0) return 0;
  for (let i = 0; i < rows.length; i += BATCH) {
    await native.put(rows.slice(i, i + BATCH));
  }
  db.exec("DELETE FROM translation_cache");
  db.exec("VACUUM");
  await db.persist();
  return rows.length;
}
