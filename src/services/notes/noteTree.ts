import type { NoteSummary } from "./types";

/** Top-level notes of a group with their children (a note whose parent is not listed stays top-level). */
export function nestNotes(notes: NoteSummary[]): { roots: NoteSummary[]; children: Map<string, NoteSummary[]> } {
  const ids = new Set(notes.map((note) => note.id));
  const children = new Map<string, NoteSummary[]>();
  const roots: NoteSummary[] = [];
  for (const note of notes) {
    if (note.parentId && note.parentId !== note.id && ids.has(note.parentId)) {
      children.set(note.parentId, [...(children.get(note.parentId) ?? []), note]);
    } else roots.push(note);
  }
  return { roots, children };
}
