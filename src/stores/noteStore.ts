import { create } from "zustand";
import { defaultNoteProvider, noteProviders, resolveNote } from "../services/notes/noteService";
import { moveNoteToTrash, restoreNoteFromTrash } from "../services/notes/noteTrash";
import { connectNoteVaults, listenNoteVaultChanges } from "../services/notes/vaultSync";
import { noteTab, usePaperTabs } from "./paperTabsStore";
import { useSplitView } from "./splitViewStore";
import type { NoteId, NoteSummary } from "../services/notes/types";

/** In-memory list of the notes the providers report (titles for tabs and the sidebar). Not an authority. */
type NoteState = {
  notes: NoteSummary[];
  loaded: boolean;
  refresh: () => Promise<void>;
  /** Creates a note in the default store (a connected vault / Notion, else app-local) and returns it. */
  createNote: (title?: string) => Promise<NoteSummary>;
  /** Renames the note in its store and moves its tabs to the new id. Returns the new id. */
  renameNote: (id: NoteId, title: string) => Promise<NoteId>;
  /** Moves the note to its store's trash and closes its tabs. Returns the trash entry id. */
  removeNote: (id: NoteId) => Promise<string>;
  /** Moves a trashed note back (from the undo toast or the trash screen). */
  restoreNote: (trashId: string) => Promise<NoteSummary>;
};

export const useNoteStore = create<NoteState>()((set, get) => ({
  notes: [],
  loaded: false,
  refresh: async () => {
    if (!get().loaded) {
      // Show the app's own notes right away: connecting Notion can wait on a Keychain prompt.
      const local = await Promise.all(noteProviders().map((provider) => provider.list().catch(() => [])));
      set({ notes: local.flat(), loaded: true });
    }
    await connectNoteVaults();
    void listenNoteVaultChanges(() => void get().refresh());
    const lists = await Promise.all(noteProviders().map((provider) => provider.list().catch(() => [])));
    set({ notes: lists.flat(), loaded: true });
  },
  createNote: async (title = "無題のノート") => {
    const provider = defaultNoteProvider();
    const note = await provider.create(title);
    set({ notes: [...get().notes.filter((n) => n.id !== note.id), note] });
    return note;
  },
  removeNote: async (id) => {
    const title = get().notes.find((n) => n.id === id)?.title ?? "無題のノート";
    const trashId = await moveNoteToTrash(id, title);
    set({ notes: get().notes.filter((n) => n.id !== id) });
    usePaperTabs.getState().closeTab(noteTab(id));
    useSplitView.getState().removeLeftTab(noteTab(id));
    return trashId;
  },
  restoreNote: async (trashId) => {
    const note = await restoreNoteFromTrash(trashId);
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
