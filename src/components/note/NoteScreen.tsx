import { lazy, Suspense, useCallback, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { noteTab, paperTab, tabForPath, tabPath } from "../../stores/paperTabsStore";
import { NOTE_LINK_SCHEME } from "../../services/notes/types";
import { useSplitView } from "../../stores/splitViewStore";
import { useReaderJump } from "../../stores/readerJumpStore";
import { inTextCitation, parseCitationLink, type NoteCitation } from "../../services/notes/citation";
import { figureFileName, noteImageUrl, rememberNoteImage } from "../../services/notes/noteImages";
import { loadPaperAssetBytes } from "../../data/package/persist";
import { getStorage } from "../../data/runtime";
import { openExternalUrl } from "../../services/openExternalUrl";
import { useInSplitPane } from "../shell/splitPaneContext";
import { resolveNote } from "../../services/notes/noteService";
import { useNoteStore } from "../../stores/noteStore";
import { useNoteDocument } from "./useNoteDocument";
import styles from "./NoteScreen.module.css";
import { NOTES_SEGMENT, TitleWithPath, type PathSegment } from "../workspace/PathPrefix";
import { isImeComposing } from "../../utils/ime";

// The editor (Tiptap / ProseMirror) loads with the first note opened, not with the app.
const NoteRichEditor = lazy(() => import("./NoteRichEditor").then((m) => ({ default: m.NoteRichEditor })));

/**
 * A note from the user's store, in a tab like a paper, edited as rich text and saved as Markdown.
 */
export function NoteScreen({ noteId: paneId }: { noteId?: string } = {}) {
  const params = useParams<{ noteId: string }>();
  const noteId = paneId ?? params.noteId ?? "";
  // One editor per note: switching notes unmounts the old one, which writes its pending edits.
  return <NoteEditor key={noteId} noteId={noteId} />;
}

function NoteEditor({ noteId }: { noteId: string }) {
  const title = useNoteStore((state) => state.notes.find((note) => note.id === noteId)?.title);
  const notes = useNoteStore((state) => state.notes);
  // Parent pages above this note (Notion child pages), or the sidebar section for a top-level note.
  const parentSegments = useMemo((): PathSegment[] => {
    const byId = new Map(notes.map((note) => [note.id, note]));
    const chain: PathSegment[] = [];
    const seen = new Set([noteId]);
    let parentId = byId.get(noteId)?.parentId;
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (!parent) break;
      chain.unshift({ key: parent.id, label: parent.title, to: tabPath(noteTab(parent.id)) });
      parentId = parent.parentId;
    }
    return chain.length > 0 ? chain : [NOTES_SEGMENT];
  }, [notes, noteId]);
  const { state, edit, flush, keepMine, takeTheirs } = useNoteDocument(noteId);
  const location = useLocation();
  const navigate = useNavigate();
  const inLeftPane = useInSplitPane();
  // A citation link opens the paper beside the note and scrolls to the cited block.
  const openLink = (href: string) => {
    if (href.startsWith(NOTE_LINK_SCHEME)) {
      // A child page opens where its parent is, like following a page link in Notion.
      const tab = noteTab(href.slice(NOTE_LINK_SCHEME.length));
      if (inLeftPane) useSplitView.getState().openSplit(tab);
      else navigate(tabPath(tab));
      return;
    }
    const target = parseCitationLink(href);
    if (!target) return void openExternalUrl(href);
    if (target.blockId) useReaderJump.getState().requestJump(target.paperId, target.blockId);
    const tab = paperTab(target.paperId);
    if (inLeftPane) navigate(tabPath(tab));
    else useSplitView.getState().openSplit(tab);
  };
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const cancelTitleRef = useRef(false);
  const commitTitle = async () => {
    const next = cancelTitleRef.current ? undefined : titleDraft?.trim();
    cancelTitleRef.current = false;
    setTitleDraft(null);
    if (!next || next === title) return;
    // Write pending edits under the old name before the file moves.
    await flush();
    const newId = await useNoteStore.getState().renameNote(noteId, next);
    if (newId !== noteId && tabForPath(location.pathname) === noteTab(noteId)) navigate(tabPath(noteTab(newId)), { replace: true });
  };
  const capabilities = useMemo(() => {
    try {
      return resolveNote(noteId).provider.capabilities;
    } catch {
      return { rename: false, images: false, tables: false };
    }
  }, [noteId]);
  const resolveImage = useCallback(async (src: string) => {
    const { provider, ref } = resolveNote(noteId);
    return noteImageUrl(noteId, provider, ref, src);
  }, [noteId]);
  // A figure dragged in from a paper: copy its image out of the paper package into the note's store.
  const saveCitationImage = useCallback(async (citation: NoteCitation) => {
    const { provider, ref } = resolveNote(noteId);
    if (!citation.image || !provider.capabilities.images || !provider.saveImage) return null;
    const inline = /^(data|blob):/.test(citation.image);
    const bytes = inline
      ? new Uint8Array(await (await fetch(citation.image)).arrayBuffer())
      : await loadPaperAssetBytes((await getStorage()).fs, citation.paperId, citation.image);
    if (!bytes?.length) return null;
    const ext = (inline ? /^data:image\/(png|jpe?g|webp)/i : /\.(png|jpe?g|webp)$/i).exec(citation.image)?.[1] ?? "png";
    const label = /^((?:Fig(?:ure)?|Table|図|表)\.?\s*[\dA-Z]+)/i.exec(citation.text.trim())?.[1] ?? citation.blockId.slice(0, 8);
    const name = figureFileName({ who: inTextCitation(citation), label, ext });
    const src = await provider.saveImage(ref, name, bytes);
    rememberNoteImage(noteId, src, bytes);
    return src;
  }, [noteId]);

  return (
    <div className={styles.container} data-testid="note-screen">
      <header className={styles.header}>
        <TitleWithPath segments={parentSegments} className={styles.titleArea}>
          {capabilities.rename ? (
            <input
              className={`${styles.title} ${styles.titleInput}`}
              value={titleDraft ?? title ?? ""}
              aria-label="ノートの題名"
              onChange={(event) => setTitleDraft(event.target.value)}
              onBlur={() => void commitTitle()}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !isImeComposing(event)) event.currentTarget.blur();
                if (event.key === "Escape") {
                  cancelTitleRef.current = true;
                  event.currentTarget.blur();
                }
              }}
            />
          ) : (
            <h1 className={styles.title}>{title ?? "ノート"}</h1>
          )}
        </TitleWithPath>
        {state.status === "ready" && (
          <span className={styles.status} aria-live="polite">
            {state.saving ? "保存中…" : state.saveError ? `保存できません: ${state.saveError}` : state.dirty ? "未保存" : "保存済み"}
          </span>
        )}
      </header>
      {state.status === "ready" && state.conflict && (
        <div className={styles.conflict} role="alert">
          <span>{state.conflict.revision ? "このノートは別の場所で変更されました。" : "このノートは別の場所で削除されました。"}</span>
          <button type="button" onClick={() => void keepMine()}>
            {state.conflict.revision ? "こちらの内容で上書き" : "こちらの内容で作り直す"}
          </button>
          {state.conflict.revision && (
            <button type="button" onClick={takeTheirs}>
              変更後の内容を読み込む
            </button>
          )}
        </div>
      )}
      <div className={styles.body}>
        {state.status === "ready" ? (
          <Suspense fallback={null}>
            <NoteRichEditor
              key={state.generation}
              markdown={state.loaded}
              capabilities={capabilities}
              onChange={edit}
              onOpenLink={openLink}
              resolveImage={resolveImage}
              saveCitationImage={saveCitationImage}
            />
          </Suspense>
        ) : (
          <p className={styles.message}>
            {state.status === "loading" ? "" : state.status === "missing" ? "このノートは見つかりません" : state.message}
          </p>
        )}
      </div>
    </div>
  );
}
