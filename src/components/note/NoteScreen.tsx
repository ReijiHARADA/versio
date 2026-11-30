import { useParams } from "react-router-dom";
import { useNoteStore } from "../../stores/noteStore";
import { useNoteDocument } from "./useNoteDocument";
import styles from "./NoteScreen.module.css";

/**
 * A note from the user's store, in a tab like a paper. The editor is plain Markdown text for now;
 * the rich editor replaces the textarea without changing how notes load and save.
 */
export function NoteScreen({ noteId: paneId }: { noteId?: string } = {}) {
  const params = useParams<{ noteId: string }>();
  const noteId = paneId ?? params.noteId ?? "";
  // One editor per note: switching notes unmounts the old one, which writes its pending edits.
  return <NoteEditor key={noteId} noteId={noteId} />;
}

function NoteEditor({ noteId }: { noteId: string }) {
  const title = useNoteStore((state) => state.notes.find((note) => note.id === noteId)?.title);
  const { state, edit, keepMine, takeTheirs } = useNoteDocument(noteId);

  return (
    <div className={styles.container} data-testid="note-screen">
      <header className={styles.header}>
        <h1 className={styles.title}>{title ?? "ノート"}</h1>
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
          <textarea
            className={styles.editor}
            value={state.text}
            onChange={(event) => edit(event.target.value)}
            placeholder="ここに書く（Markdown）"
            aria-label="ノート本文"
            spellCheck={false}
          />
        ) : (
          <p className={styles.message}>
            {state.status === "loading" ? "" : state.status === "missing" ? "このノートは見つかりません" : state.message}
          </p>
        )}
      </div>
    </div>
  );
}
