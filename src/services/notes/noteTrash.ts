import { getStorage } from "../../data/runtime";
import {
  deleteTrashedNote,
  getTrashedNote,
  insertTrashedNote,
  listTrashedNotes,
  listTrashedNotesBefore,
  setTrashedNoteTime,
  type TrashedNoteRow,
} from "../../data/repositories/noteTrashRepository";
import { noteProviders, resolveNote } from "./noteService";
import type { NoteId, NoteSummary } from "./types";

/**
 * Notes go to their own store's trash (Versio's hidden `notes/.trash`, Finder's Trash for a vault, Notion's trash).
 * Each move is recorded in SQLite so the Versio trash screen lists them and can move them back or delete them.
 */

const NOT_IN_TRASH = "ゴミ箱にノートが見つかりません";

/** Moves the note to its store's trash and returns the trash entry id. */
export async function moveNoteToTrash(id: NoteId, title: string): Promise<string> {
  const { provider, ref } = resolveNote(id);
  if (!provider.remove) throw new Error("この保存先のノートはゴミ箱に移動できません");
  const trashRef = await provider.remove(ref);
  const row: TrashedNoteRow = {
    id: crypto.randomUUID(),
    noteId: id,
    providerId: provider.id,
    storeLabel: provider.label,
    title,
    originalRef: ref,
    trashRef,
    trashedAt: new Date().toISOString(),
  };
  const { db } = await getStorage();
  insertTrashedNote(db, row);
  return row.id;
}

function providerOf(row: TrashedNoteRow) {
  return noteProviders().find((provider) => provider.id === row.providerId);
}

/** Moves a trashed note back into its store; returns the note (its name may differ when the old one was taken). */
export async function restoreNoteFromTrash(trashId: string): Promise<NoteSummary> {
  const { db } = await getStorage();
  const row = getTrashedNote(db, trashId);
  if (!row) throw new Error(NOT_IN_TRASH);
  const provider = providerOf(row);
  if (!provider?.restore) throw new Error(`「${row.storeLabel}」に接続されていないため元に戻せません`);
  try {
    const note = await provider.restore(row.trashRef, row.originalRef);
    deleteTrashedNote(db, row.id);
    return note;
  } catch (error) {
    // Emptied from the store's own trash in the meantime: nothing left to restore.
    if (error instanceof Error && error.message.includes(NOT_IN_TRASH)) deleteTrashedNote(db, row.id);
    throw error;
  }
}

/** Deletes the trashed note for good where the store allows it (Notion empties its own trash), and forgets it. */
async function purge(row: TrashedNoteRow): Promise<void> {
  const provider = providerOf(row);
  if (provider?.purge) await provider.purge(row.trashRef);
}

export async function permanentlyDeleteTrashedNote(trashId: string): Promise<void> {
  const { db } = await getStorage();
  const row = getTrashedNote(db, trashId);
  if (!row) return;
  await purge(row);
  deleteTrashedNote(db, row.id);
}

export async function listTrashedNoteRows(): Promise<TrashedNoteRow[]> {
  const { db } = await getStorage();
  return listTrashedNotes(db);
}

export async function purgeTrashedNotesBefore(cutoffIso: string): Promise<number> {
  const { db } = await getStorage();
  const rows = listTrashedNotesBefore(db, cutoffIso);
  for (const row of rows) {
    await purge(row).catch(() => undefined);
    deleteTrashedNote(db, row.id);
  }
  return rows.length;
}

export async function renewTrashedNotesBefore(cutoffIso: string, renewedAt: string): Promise<number> {
  const { db } = await getStorage();
  const rows = listTrashedNotesBefore(db, cutoffIso);
  for (const row of rows) setTrashedNoteTime(db, row.id, renewedAt);
  return rows.length;
}

export async function emptyNoteTrash(): Promise<number> {
  const { db } = await getStorage();
  const rows = listTrashedNotes(db);
  for (const row of rows) {
    await purge(row).catch(() => undefined);
    deleteTrashedNote(db, row.id);
  }
  return rows.length;
}
