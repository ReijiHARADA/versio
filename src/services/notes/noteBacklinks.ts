import { create } from "zustand";
import { citedPaperIds } from "./citation";
import { onNotesChanged, resolveNote } from "./noteService";
import type { NoteId, NoteSummary } from "./types";

/**
 * Which notes cite which papers, read from the notes themselves (`versio://paper/<id>` links).
 * A rebuildable cache, not a second copy: notes stay the authority. Entries are reused while the
 * store reports the same modification time and dropped when a note changes.
 */
const cache = new Map<NoteId, { stamp: string; papers: Set<string> }>();

/** Bumped whenever a note's links may have changed; views listing citing notes re-read on it. */
export const useBacklinksVersion = create<{ version: number }>()(() => ({ version: 0 }));
const bump = () => useBacklinksVersion.setState((state) => ({ version: state.version + 1 }));

onNotesChanged((ids) => {
  for (const id of ids) cache.delete(id);
  bump();
});

/** Forget a note's links after Versio itself saved it. */
export function invalidateNoteBacklinks(id: NoteId): void {
  cache.delete(id);
  bump();
}

async function papersOf(note: NoteSummary): Promise<Set<string>> {
  const hit = cache.get(note.id);
  if (hit && note.updatedAt && hit.stamp === note.updatedAt) return hit.papers;
  try {
    const { provider, ref } = resolveNote(note.id);
    const content = await provider.read(ref);
    const papers = citedPaperIds(content?.markdown ?? "");
    cache.set(note.id, { stamp: note.updatedAt ?? "", papers });
    return papers;
  } catch {
    return new Set();
  }
}

export async function notesCitingPaper(paperId: string, notes: NoteSummary[]): Promise<NoteSummary[]> {
  const out: NoteSummary[] = [];
  for (let i = 0; i < notes.length; i += 8) {
    const chunk = notes.slice(i, i + 8);
    const found = await Promise.all(chunk.map(async (note) => ((await papersOf(note)).has(paperId) ? note : null)));
    for (const note of found) if (note) out.push(note);
  }
  return out;
}
