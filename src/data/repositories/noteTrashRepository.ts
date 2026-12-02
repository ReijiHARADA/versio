import type { SqliteClient } from "../sqlite/client";

/** A note moved to its store's trash. `trashRef` is where the store put it (see `NoteProvider.remove`). */
export type TrashedNoteRow = {
  id: string;
  noteId: string;
  providerId: string;
  /** The store's name when it was trashed ("Versio", a vault name, "Notion"). */
  storeLabel: string;
  title: string;
  originalRef: string;
  trashRef: string;
  trashedAt: string;
};

function toRow(row: Record<string, unknown>): TrashedNoteRow {
  return {
    id: String(row.id),
    noteId: String(row.note_id),
    providerId: String(row.provider_id),
    storeLabel: String(row.store_label),
    title: String(row.title),
    originalRef: String(row.original_ref),
    trashRef: String(row.trash_ref),
    trashedAt: String(row.trashed_at),
  };
}

export function insertTrashedNote(db: SqliteClient, row: TrashedNoteRow): void {
  db.exec(
    "INSERT INTO trashed_notes (id, note_id, provider_id, store_label, title, original_ref, trash_ref, trashed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [row.id, row.noteId, row.providerId, row.storeLabel, row.title, row.originalRef, row.trashRef, row.trashedAt]
  );
}

export function listTrashedNotes(db: SqliteClient): TrashedNoteRow[] {
  return db.query("SELECT * FROM trashed_notes ORDER BY trashed_at DESC").map(toRow);
}

export function getTrashedNote(db: SqliteClient, id: string): TrashedNoteRow | null {
  const row = db.query("SELECT * FROM trashed_notes WHERE id = ?", [id])[0];
  return row ? toRow(row) : null;
}

export function deleteTrashedNote(db: SqliteClient, id: string): void {
  db.exec("DELETE FROM trashed_notes WHERE id = ?", [id]);
}

export function listTrashedNotesBefore(db: SqliteClient, cutoffIso: string): TrashedNoteRow[] {
  return db.query("SELECT * FROM trashed_notes WHERE trashed_at <= ?", [cutoffIso]).map(toRow);
}

export function setTrashedNoteTime(db: SqliteClient, id: string, trashedAt: string): void {
  db.exec("UPDATE trashed_notes SET trashed_at = ? WHERE id = ?", [trashedAt, id]);
}
