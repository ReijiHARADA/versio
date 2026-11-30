import { useCallback, useEffect, useRef, useState } from "react";
import { onNotesChanged, registerNoteFlusher, resolveNote } from "../../services/notes/noteService";
import { invalidateNoteBacklinks } from "../../services/notes/noteBacklinks";
import type { NoteContent, NoteId } from "../../services/notes/types";

export const NOTE_SAVE_DELAY_MS = 800;

export type NoteDocState =
  | { status: "loading" }
  | { status: "missing" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      text: string;
      /** Text the editor was last loaded with; a new value (load, "load theirs") remounts the editor. */
      loaded: string;
      generation: number;
      saving: boolean;
      dirty: boolean;
      conflict: NoteContent | null;
      saveError: string | null;
    };

/**
 * Loads a note and saves edits on a debounce. A save only lands while the note's revision is the
 * one we last read or wrote; otherwise it stops and reports the conflict (nothing is overwritten).
 * Pending edits are written when the note closes.
 */
export function useNoteDocument(noteId: NoteId) {
  const [state, setState] = useState<NoteDocState>({ status: "loading" });
  const revisionRef = useRef<string | null>(null);
  const pendingRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingRef = useRef<Promise<void> | null>(null);
  /** Newer version found on save; autosave pauses until the user picks a side. */
  const conflictRef = useRef<NoteContent | null>(null);
  const textRef = useRef("");

  const save = useCallback(async () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    await savingRef.current;
    const text = pendingRef.current;
    if (text == null || conflictRef.current) return;
    pendingRef.current = null;
    const run = (async () => {
      setState((s) => (s.status === "ready" ? { ...s, saving: true } : s));
      try {
        const { provider, ref } = resolveNote(noteId);
        const result = await provider.write(ref, text, revisionRef.current);
        if (result.ok) {
          revisionRef.current = result.revision;
          invalidateNoteBacklinks(noteId);
          setState((s) => (s.status === "ready" ? { ...s, saving: false, dirty: pendingRef.current != null, saveError: null } : s));
        } else {
          // Keep the unsaved text in the editor; the user picks a side.
          pendingRef.current = pendingRef.current ?? text;
          const conflict = result.conflict ?? { markdown: "", revision: "" };
          conflictRef.current = conflict;
          setState((s) => (s.status === "ready" ? { ...s, saving: false, dirty: true, conflict } : s));
        }
      } catch (error) {
        // Keep the text on screen; the next edit (or close) retries.
        pendingRef.current = pendingRef.current ?? text;
        const saveError = error instanceof Error ? error.message : "保存に失敗しました";
        setState((s) => (s.status === "ready" ? { ...s, saving: false, dirty: true, saveError } : s));
      }
    })();
    savingRef.current = run;
    await run;
  }, [noteId]);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    (async () => {
      try {
        const { provider, ref } = resolveNote(noteId);
        const content = await provider.read(ref);
        if (cancelled) return;
        if (!content) return setState({ status: "missing" });
        revisionRef.current = content.revision;
        textRef.current = content.markdown;
        conflictRef.current = null;
        setState({ status: "ready", text: content.markdown, loaded: content.markdown, generation: 0, saving: false, dirty: false, conflict: null, saveError: null });
      } catch (error) {
        if (!cancelled) setState({ status: "error", message: error instanceof Error ? error.message : "ノートを開けません" });
      }
    })();
    return () => {
      cancelled = true;
      void save();
    };
  }, [noteId, save]);

  useEffect(() => registerNoteFlusher(save), [save]);

  // Changed outside Versio: reload when there are no unsaved edits, else show the conflict now
  // (our own writes come back with the revision we already hold and are ignored).
  useEffect(
    () =>
      onNotesChanged((ids) => {
        if (!ids.has(noteId)) return;
        void (async () => {
          await savingRef.current;
          try {
            const { provider, ref } = resolveNote(noteId);
            const content = await provider.read(ref);
            if (content?.revision === revisionRef.current) return;
            const theirs = content ?? { markdown: "", revision: "" };
            if (pendingRef.current == null && !conflictRef.current) {
              if (!content) {
                // Deleted elsewhere: keep the text on screen and offer to recreate it.
                conflictRef.current = theirs;
                return setState((s) => (s.status === "ready" ? { ...s, conflict: theirs } : s));
              }
              revisionRef.current = content.revision;
              textRef.current = content.markdown;
              setState((s) =>
                s.status === "ready"
                  ? { ...s, text: content.markdown, loaded: content.markdown, generation: s.generation + 1, dirty: false }
                  : s
              );
            } else {
              conflictRef.current = theirs;
              setState((s) => (s.status === "ready" ? { ...s, conflict: theirs } : s));
            }
          } catch {
            // The next save reports it.
          }
        })();
      }),
    [noteId]
  );

  const edit = useCallback(
    (text: string) => {
      pendingRef.current = text;
      textRef.current = text;
      setState((s) => (s.status === "ready" ? { ...s, text, dirty: true } : s));
      if (conflictRef.current) return;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => void save(), NOTE_SAVE_DELAY_MS);
    },
    [save]
  );

  /** Conflict: keep my text and write it over the newer version. */
  const keepMine = useCallback(async () => {
    const conflict = conflictRef.current;
    if (!conflict) return;
    conflictRef.current = null;
    revisionRef.current = conflict.revision || null;
    pendingRef.current = textRef.current;
    setState((s) => (s.status === "ready" ? { ...s, conflict: null } : s));
    await save();
  }, [save]);

  /** Conflict: drop my edits and load the other version. */
  const takeTheirs = useCallback(() => {
    const conflict = conflictRef.current;
    if (!conflict) return;
    conflictRef.current = null;
    pendingRef.current = null;
    revisionRef.current = conflict.revision || null;
    textRef.current = conflict.markdown;
    setState((s) => ({
      status: "ready",
      text: conflict.markdown,
      loaded: conflict.markdown,
      generation: s.status === "ready" ? s.generation + 1 : 0,
      saving: false,
      dirty: false,
      conflict: null,
      saveError: null,
    }));
  }, []);

  return { state, edit, flush: save, keepMine, takeTheirs };
}
