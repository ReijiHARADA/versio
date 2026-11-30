import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { notesCitingPaper, useBacklinksVersion } from "../../../services/notes/noteBacklinks";
import type { NoteSummary } from "../../../services/notes/types";
import { useNoteStore } from "../../../stores/noteStore";
import { noteTab, tabPath } from "../../../stores/paperTabsStore";
import { useSplitView } from "../../../stores/splitViewStore";
import { useInSplitPane } from "../../shell/splitPaneContext";
import styles from "./PaperInfoPanel.module.css";

/** Notes that cite this paper (the other half of the note → paper links). Hidden when there are none. */
export function PaperNotesSection({ paperId }: { paperId: string }) {
  const notes = useNoteStore((state) => state.notes);
  const loaded = useNoteStore((state) => state.loaded);
  const version = useBacklinksVersion((state) => state.version);
  const [citing, setCiting] = useState<NoteSummary[]>([]);
  const inLeftPane = useInSplitPane();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loaded) void useNoteStore.getState().refresh();
  }, [loaded]);
  useEffect(() => {
    let cancelled = false;
    void notesCitingPaper(paperId, notes).then((list) => {
      if (!cancelled) setCiting(list);
    });
    return () => {
      cancelled = true;
    };
  }, [paperId, notes, version]);

  if (citing.length === 0) return null;
  // Open the note beside the paper.
  const open = (note: NoteSummary) => {
    const tab = noteTab(note.id);
    if (inLeftPane) navigate(tabPath(tab));
    else useSplitView.getState().openSplit(tab);
  };
  return (
    <section className={styles.section} data-testid="paper-notes">
      <h3 className={styles.sectionTitle}>引用しているノート</h3>
      <ul className={styles.noteList}>
        {citing.map((note) => (
          <li key={note.id}>
            <button type="button" className={styles.link} onClick={() => open(note)}>
              {note.title}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
