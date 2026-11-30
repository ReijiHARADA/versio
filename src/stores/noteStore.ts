import { create } from "zustand";
import { noteProviders, resolveNote } from "../services/notes/noteService";
import { noteTab, usePaperTabs } from "./paperTabsStore";
import { useSplitView } from "./splitViewStore";
import type { NoteId, NoteSummary } from "../services/notes/types";

/** In-memory list of the notes the providers report (titles for tabs and the sidebar). Not an authority. */
type NoteState = {
  notes: NoteSummary[];
  loaded: boolean;
  refresh: () => Promise<void>;
  /** Creates a note in the default (first) provider and returns it. */
  createNote: (title?: string) => Promise<NoteSummary>;
  /** Renames the note in its store and moves its tabs to the new id. Returns the new id. */
  renameNote: (id: NoteId, title: string) => Promise<NoteId>;
};

export const useNoteStore = create<NoteState>()((set, get) => ({
  notes: [],
  loaded: false,
  refresh: async () => {
    const lists = await Promise.all(noteProviders().map((provider) => provider.list().catch(() => [])));
    set({ notes: lists.flat(), loaded: true });
  },
  createNote: async (title = "無題のノート") => {
    const [provider] = noteProviders();
    const note = await provider.create(title);
    set({ notes: [...get().notes.filter((n) => n.id !== note.id), note] });
    return note;
  },
  renameNote: async (id, title) => {
    const { provider, ref } = resolveNote(id);
    if (!provider.rename || !title.trim()) return id;
    const note = await provider.rename(ref, title.trim());
    set({ notes: get().notes.map((n) => (n.id === id ? note : n)) });
    if (note.id !== id) {
      usePaperTabs.getState().replaceTab(noteTab(id), noteTab(note.id));
      useSplitView.getState().replaceTab(noteTab(id), noteTab(note.id));
    }
    return note.id;
  },
}));

export function noteTitle(id: NoteId): string | null {
  return useNoteStore.getState().notes.find((note) => note.id === id)?.title ?? null;
}
