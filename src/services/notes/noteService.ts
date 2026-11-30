import { getStorage } from "../../data/runtime";
import { createLocalNoteProvider, LOCAL_PROVIDER_ID } from "./localProvider";
import type { NoteId, NoteProvider } from "./types";

const providers = new Map<string, NoteProvider>();

function ensureProviders() {
  if (providers.size === 0) {
    const local = createLocalNoteProvider(async () => (await getStorage()).fs);
    providers.set(local.id, local);
  }
}

/** Replaces the providers (tests). */
export function setNoteProvidersForTests(list: NoteProvider[]): void {
  providers.clear();
  for (const provider of list) providers.set(provider.id, provider);
}

export function noteProviders(): NoteProvider[] {
  ensureProviders();
  return [...providers.values()];
}

/** Replaces the connected external stores (vaults, Notion); the app-local store always stays. */
export function setExternalNoteProviders(list: NoteProvider[]): void {
  ensureProviders();
  for (const id of [...providers.keys()]) if (id !== LOCAL_PROVIDER_ID) providers.delete(id);
  for (const provider of list) providers.set(provider.id, provider);
}

/** Where new notes go: the first connected external store, else app-local Markdown. */
export function defaultNoteProvider(): NoteProvider {
  const all = noteProviders();
  return all.find((provider) => provider.id !== LOCAL_PROVIDER_ID) ?? all[0];
}

type ChangeListener = (ids: Set<NoteId>) => void;
const changeListeners = new Set<ChangeListener>();

/** Notes changed outside Versio (file watcher, remote edit). */
export function onNotesChanged(listener: ChangeListener): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

export function emitNotesChanged(ids: Iterable<NoteId>): void {
  const set = new Set(ids);
  if (set.size === 0) return;
  for (const listener of changeListeners) listener(set);
}

export function parseNoteId(id: NoteId): { providerId: string; ref: string } {
  const at = id.indexOf(":");
  if (at <= 0) throw new Error("無効なノートです");
  return { providerId: id.slice(0, at), ref: id.slice(at + 1) };
}

/** Provider and provider-local ref of a note id. */
export function resolveNote(id: NoteId): { provider: NoteProvider; ref: string } {
  ensureProviders();
  const { providerId, ref } = parseNoteId(id);
  const provider = providers.get(providerId);
  if (!provider) throw new Error("このノートの保存先は接続されていません");
  return { provider, ref };
}

/** Pending note edits, written on app close (`flushPersistence`). */
const flushers = new Set<() => Promise<void>>();

export function registerNoteFlusher(flush: () => Promise<void>): () => void {
  flushers.add(flush);
  return () => {
    flushers.delete(flush);
  };
}

export async function flushOpenNotes(): Promise<void> {
  await Promise.all([...flushers].map((flush) => flush().catch(() => undefined)));
}
