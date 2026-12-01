import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  AddIcon as Plus,
  NotebookMinimalisticIcon as Notebook,
  PenIcon as Pencil,
  SidebarIcon as SplitIcon,
  TrashBinMinimalisticIcon as Trash2,
} from "@solar-icons/react/linear";
import { flushOpenNotes, noteProviders, resolveNote } from "../../services/notes/noteService";
import { nestNotes } from "../../services/notes/noteTree";
import type { NoteSummary } from "../../services/notes/types";
import { useNoteStore } from "../../stores/noteStore";
import { noteTab, tabForPath, tabPath } from "../../stores/paperTabsStore";
import { openInFocusedSplitPane, useSplitView } from "../../stores/splitViewStore";
import { showToast } from "../../stores/toastStore";
import { isImeComposing } from "../../utils/ime";
import { MotionDiv } from "../ui/Presence";
import motion from "../../styles/motion.module.css";
import styles from "./AppSidebar.module.css";

/** Notes by store; a store label shows only when notes come from more than one. */
function groupNotes(notes: NoteSummary[]): { providerId: string; label: string | null; notes: NoteSummary[] }[] {
  const groups = new Map<string, NoteSummary[]>();
  for (const note of notes) {
    const providerId = note.id.slice(0, note.id.indexOf(":"));
    groups.set(providerId, [...(groups.get(providerId) ?? []), note]);
  }
  const labels = new Map(noteProviders().map((provider) => [provider.id, provider.label]));
  return [...groups].map(([providerId, list]) => ({
    providerId,
    label: groups.size > 1 ? (labels.get(providerId) ?? null) : null,
    notes: list,
  }));
}

const MENU_WIDTH = 220;

/**
 * Notes from the connected stores. Opening one works like a paper tab; double-click renames it,
 * right-click offers split view, rename and moving it to its store's trash.
 */
export function NotesSection({ panePath }: { panePath: string }) {
  const notes = useNoteStore((state) => state.notes);
  const loaded = useNoteStore((state) => state.loaded);
  const navigate = useNavigate();
  const location = useLocation();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ note: NoteSummary; top: number; left: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!loaded) void useNoteStore.getState().refresh();
  }, [loaded]);

  // Pages shared with the Notion integration later (or notes made in another app) show up when
  // Versio comes back to the front, at most every 30 seconds.
  useEffect(() => {
    let last = Date.now();
    const onFocus = () => {
      if (Date.now() - last < 30_000) return;
      last = Date.now();
      void useNoteStore.getState().refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
    };
  }, [menu]);

  const paneTab = tabForPath(panePath);
  const open = (id: string) => {
    const to = tabPath(noteTab(id));
    if (!openInFocusedSplitPane(to)) navigate(to);
  };
  const onNewNote = async () => {
    try {
      const note = await useNoteStore.getState().createNote();
      open(note.id);
      setEditingId(note.id);
    } catch (error) {
      showToast({ kind: "error", message: error instanceof Error ? error.message : "ノートを作成できませんでした" });
    }
  };
  const rename = async (note: NoteSummary, title: string) => {
    setEditingId(null);
    if (!title.trim() || title.trim() === note.title) return;
    try {
      // Pending edits go to the file before it moves.
      await flushOpenNotes();
      const newId = await useNoteStore.getState().renameNote(note.id, title.trim());
      if (newId !== note.id && tabForPath(location.pathname) === noteTab(note.id)) navigate(tabPath(noteTab(newId)), { replace: true });
    } catch (error) {
      showToast({ kind: "error", message: error instanceof Error ? error.message : "名称を変更できませんでした" });
    }
  };
  const remove = async (note: NoteSummary) => {
    setMenu(null);
    try {
      await flushOpenNotes();
      const routed = tabForPath(location.pathname) === noteTab(note.id);
      await useNoteStore.getState().removeNote(note.id);
      if (routed) navigate("/");
      showToast({ kind: "info", message: `「${note.title}」をゴミ箱に移しました` });
    } catch (error) {
      showToast({ kind: "error", message: error instanceof Error ? error.message : "ノートを削除できませんでした" });
    }
  };
  const canRemove = (note: NoteSummary) => {
    try {
      return Boolean(resolveNote(note.id).provider.remove);
    } catch {
      return false;
    }
  };

  /** One note row; children (Notion child pages) nest under it with the workspace tree guide. */
  const renderNote = (note: NoteSummary, depth: number, children: Map<string, NoteSummary[]>): React.ReactNode => {
    const kids = children.get(note.id);
    const to = tabPath(noteTab(note.id));
    const active = paneTab === noteTab(note.id);
    const className = `${styles.item} ${depth ? styles.treePaper : ""} ${active ? styles.active : ""}`;
    const indent = depth ? ({ "--tree-indent": `${depth * 16}px` } as React.CSSProperties) : undefined;
    const row =
      editingId === note.id ? (
        <div key={note.id} className={className} style={indent}>
          <span className={styles.iconSlot}>
            <Notebook size={16} />
          </span>
          <NoteNameInput initial={note.title} onDone={(title) => void rename(note, title ?? note.title)} />
        </div>
      ) : (
        <NavLink
          key={note.id}
          to={to}
          draggable={false}
          className={className}
          style={indent}
          aria-current={active ? "page" : false}
          title={note.title}
          onClick={(event) => {
            if (openInFocusedSplitPane(to)) event.preventDefault();
          }}
          onDoubleClick={(event) => {
            event.preventDefault();
            setEditingId(note.id);
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            setMenu({
              note,
              top: Math.min(event.clientY + 4, window.innerHeight - 140),
              left: Math.min(Math.max(8, event.clientX), window.innerWidth - MENU_WIDTH - 8),
            });
          }}
        >
          <span className={styles.iconSlot}>
            <Notebook size={16} />
          </span>
          <span className={styles.itemLabel}>{note.title}</span>
        </NavLink>
      );
    if (!depth && !kids) return row;
    // A nested row's wrapper owns the tree-guide pseudo-elements; the row's own are its fill.
    return (
      <div key={note.id}>
        {row}
        {kids && (
          <div className={styles.treeNested}>
            <div className={styles.treeNestedClip} style={{ "--tree-line-x": `${(depth + 1) * 16 - 7}px` } as React.CSSProperties}>
              {kids.map((child) => renderNote(child, depth + 1, children))}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <section className={styles.section} data-testid="sidebar-notes">
      <h2 className={styles.sectionTitle}>
        <span className={styles.label}>ノート</span>
        <button type="button" className={styles.sectionAdd} onClick={() => void onNewNote()} title="新規ノート" aria-label="新規ノート">
          <Plus size={14} />
        </button>
      </h2>
      {groupNotes(notes).map((group) => (
        <nav key={group.providerId} className={styles.nav} aria-label={group.label ?? undefined}>
          {group.label && <div className={styles.noteGroupLabel}>{group.label}</div>}
          {(() => {
            const { roots, children } = nestNotes(group.notes);
            return roots.map((note) => renderNote(note, 0, children));
          })()}
        </nav>
      ))}
      {menu &&
        createPortal(
          <MotionDiv
            ref={menuRef}
            className={`${styles.projectMenu} ${motion.popover}`}
            role="menu"
            style={{ top: menu.top, left: menu.left }}
          >
            <button
              type="button"
              className={styles.projectMenuItem}
              role="menuitem"
              onClick={() => {
                setMenu(null);
                useSplitView.getState().openSplit(noteTab(menu.note.id));
              }}
            >
              <SplitIcon size={14} />
              左右に分割して開く
            </button>
            <button
              type="button"
              className={styles.projectMenuItem}
              role="menuitem"
              onClick={() => {
                setMenu(null);
                setEditingId(menu.note.id);
              }}
            >
              <Pencil size={14} />
              名称を変更
            </button>
            {canRemove(menu.note) && (
              <>
                <div className={styles.projectMenuSeparator} role="separator" />
                <button
                  type="button"
                  className={`${styles.projectMenuItem} ${styles.projectMenuDanger}`}
                  role="menuitem"
                  onClick={() => void remove(menu.note)}
                >
                  <Trash2 size={14} />
                  ゴミ箱に移す
                </button>
              </>
            )}
          </MotionDiv>,
          document.body
        )}
    </section>
  );
}

/** Inline title field: Enter or leaving it renames, Escape keeps the old name. */
function NoteNameInput({ initial, onDone }: { initial: string; onDone: (title: string | null) => void }) {
  const [value, setValue] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const finish = (title: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(title);
  };
  return (
    <div className={styles.inlineName}>
      <div className={styles.inlineField}>
        <input
          ref={input}
          aria-label="ノートの名称"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onBlur={() => finish(value)}
          onKeyDown={(event) => {
            if (isImeComposing(event)) return;
            if (event.key === "Escape") finish(null);
            if (event.key === "Enter") {
              event.preventDefault();
              finish(value);
            }
          }}
        />
      </div>
    </div>
  );
}
