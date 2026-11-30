import { create } from "zustand";
import { noteProviders } from "../services/notes/noteService";
import type { NoteId, NoteSummary } from "../services/notes/types";

/** In-memory list of the notes the providers report (titles for tabs and the sidebar). Not an authority. */
type NoteState = {
  notes: NoteSummary[];
  loaded: boolean;
  refresh: () => Promise<void>;
  /** Creates a note in the default (first) provider and returns it. */
  createNote: (title?: string) => Promise<NoteSummary>;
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
}));

export function noteTitle(id: NoteId): string | null {
  return useNoteStore.getState().notes.find((note) => note.id === id)?.title ?? null;
}
