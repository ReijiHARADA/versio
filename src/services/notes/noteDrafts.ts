import type { NoteId } from "./types";

/**
 * Edits that could not be written to the note's store (offline, token revoked, a conflict left
 * open). Kept on this device until a save lands, so closing the note or quitting never drops them.
 */
export type NoteDraft = { text: string; baseRevision: string | null; savedAt: number };

const PREFIX = "versio.noteDraft:";

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function readNoteDraft(noteId: NoteId): NoteDraft | null {
  try {
    const raw = storage()?.getItem(PREFIX + noteId);
    if (!raw) return null;
    const draft = JSON.parse(raw) as NoteDraft;
    return typeof draft?.text === "string" ? draft : null;
  } catch {
    return null;
  }
}

export function writeNoteDraft(noteId: NoteId, text: string, baseRevision: string | null): void {
  try {
    storage()?.setItem(PREFIX + noteId, JSON.stringify({ text, baseRevision, savedAt: Date.now() } satisfies NoteDraft));
  } catch {
    // Storage full or unavailable: the text is still on screen.
  }
}

export function clearNoteDraft(noteId: NoteId): void {
  try {
    storage()?.removeItem(PREFIX + noteId);
  } catch {
    // nothing to clear
  }
}
