import { useTagColors } from "../../stores/tagColors";
import { openTagMenu } from "../library/TagMenu";
import { tagColorStyle } from "../../domain/labelColors";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { NavLink, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import {
  AltArrowLeftIcon as ChevronLeft,
  AltArrowRightIcon as ChevronRight,
  InboxIcon as Inbox,
  LibraryIcon as Library,
  NotebookMinimalisticIcon as Notebook,
  PanelLeftCloseIcon as PanelLeftClose,
  PanelLeftOpenIcon as PanelLeftOpen,
  AddIcon as Plus,
  MagnifierIcon as Search,
  SettingsIcon as Settings,
  StarIcon as Star,
  TagIcon as Tag,
  TrashBinMinimalisticIcon as Trash2,
  CloseIcon as X,
} from "@solar-icons/react/linear";
import type { WorkspaceNode } from "../../types/project";
import {
  clampSidebarWidth,
  DEFAULT_SIDEBAR_WIDTH,
  useAppStore,
} from "../../stores/appStore";
import {
  INBOX_DROP_ID,
  usePaperDragStore,
} from "../../stores/paperDragStore";
import { setTranslationUiDeferReason } from "../../utils/batchBlockUpdates";
import { WorkspaceTree } from "./WorkspaceTree";
import { useNoteStore } from "../../stores/noteStore";
import { showToast } from "../../stores/toastStore";
import { noteProviders } from "../../services/notes/noteService";
import type { NoteSummary } from "../../services/notes/types";
import { noteTab, tabForPath, tabPath } from "../../stores/paperTabsStore";
import { useLibraryCache } from "../../stores/libraryCache";
import { openInFocusedSplitPane, splitTabPath, useSplitView } from "../../stores/splitViewStore";
import { SearchExpansionButton } from "./SearchExpansionButton";
import styles from "./AppSidebar.module.css";
import { useSelectionSlide } from "./useSelectionSlide";

type AppSidebarProps = {
  workspaceNodes: WorkspaceNode[];
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onNewWorkspace: () => void;
  onNewChild: (node: WorkspaceNode) => void;
  onDeleteNode: (node: WorkspaceNode) => Promise<void>;
  onAddPaperToWorkspace: (node: WorkspaceNode) => void;
  activeNodeId?: string | null;
  inboxCount: number;
  /** Hide the settings footer (used by Settings GIF capture crop). */
  showSettings?: boolean;
  /** Folder ids that start collapsed (Settings GIF capture). */
  initialCollapsedIds?: readonly string[];
};

/** Below this window width the sidebar always collapses and opens on hover. */
const NARROW_WINDOW_QUERY = "(max-width: 1023px)";

function subscribeNarrow(onChange: () => void) {
  const query = window.matchMedia(NARROW_WINDOW_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function isNarrowWindow() {
  return window.matchMedia(NARROW_WINDOW_QUERY).matches;
}

export function AppSidebar({
  workspaceNodes,
  searchQuery,
  onSearchChange,
  onNewWorkspace,
  onNewChild,
  onDeleteNode,
  onAddPaperToWorkspace,
  activeNodeId,
  inboxCount,
  showSettings = true,
  initialCollapsedIds,
}: AppSidebarProps) {
  const sidebarRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  useSelectionSlide(asideRef, {
    item: styles.item,
    active: styles.active,
    ghost: styles.selectionGhost,
    arriving: styles.selectionArriving,
  });

  const storedMode = useAppStore((state) => state.displaySettings.sidebarMode);
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrowWindow);
  // Hover-to-open only in narrow windows; a wide window is either pinned open or collapsed.
  const sidebarMode = narrow ? "auto" : storedMode === "expanded" ? "expanded" : "collapsed";
  const storedWidth = useAppStore((state) => state.displaySettings.sidebarWidth);
  const setDisplaySettings = useAppStore((state) => state.setDisplaySettings);
  const navigate = useNavigate();
  const location = useLocation();
  const tagFilter = useAppStore((state) => state.libraryFilter.tag);
  const tagColors = useTagColors((state) => state.colors);
  const setLibraryFilter = useAppStore((state) => state.setLibraryFilter);
  const papers = useLibraryCache((state) => state.papers);
  const allTags = useMemo(
    () =>
      [...new Set(papers.filter((paper) => !paper.trashedAt).flatMap((paper) => paper.tags ?? []))].sort((a, b) =>
        a.localeCompare(b, "ja")
      ),
    [papers]
  );
  // While split with the left pane focused, the sidebar shows and drives that pane.
  const leftPaneTab = useSplitView((state) => (state.focus === "left" ? state.tab : null));
  const panePath = leftPaneTab ? splitTabPath(leftPaneTab) : location.pathname;
  const tagActive = panePath === "/" && tagFilter != null;
  const navigationType = useNavigationType();
  // HashRouter stores the entry index in history.state.idx; track the furthest one for "forward".
  const historyIdx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
  const maxHistoryIdx = useRef(historyIdx);
  if (navigationType === "PUSH") maxHistoryIdx.current = historyIdx;
  else maxHistoryIdx.current = Math.max(maxHistoryIdx.current, historyIdx);
  void location; // re-render on every navigation so the idx above stays current
  // The search follows the pane it drives (the left one while split and focused there).
  const searchScope = searchScopeLabel(panePath, workspaceNodes);
  const searchShortcut = panePath.startsWith("/reader/") ? "⌘F" : "⌘K";
  const canGoBack = historyIdx > 0;
  const canGoForward = historyIdx < maxHistoryIdx.current;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return;
      if (e.key === "[") navigate(-1);
      else if (e.key === "]") navigate(1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);
  const draggingPaperId = usePaperDragStore((state) => state.draggingPaperId);
  const dropTargetId = usePaperDragStore((state) => state.dropTargetId);
  const pointerX = usePaperDragStore((state) => state.pointerX);
  const pointerY = usePaperDragStore((state) => state.pointerY);
  const [pointerOverSidebar, setPointerOverSidebar] = useState(false);
  const [draftWidth, setDraftWidth] = useState<number | null>(null);
  const [resizing, setResizing] = useState(false);
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const draftWidthRef = useRef<number | null>(null);

  const sidebarWidth = clampSidebarWidth(draftWidth ?? storedWidth ?? DEFAULT_SIDEBAR_WIDTH);
  draftWidthRef.current = draftWidth;

  useEffect(() => {
    if (!draggingPaperId) {
      setPointerOverSidebar(false);
      return;
    }
    const el = sidebarRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPointerOverSidebar(
      pointerX >= rect.left &&
        pointerX <= rect.right &&
        pointerY >= rect.top &&
        pointerY <= rect.bottom
    );
  }, [draggingPaperId, pointerX, pointerY]);

  // Defer streaming translation React patches while the user works in the shell
  // so sidebar open / folder create stay responsive during PLaMo translation.
  useEffect(() => {
    const el = sidebarRef.current;
    if (!el) return;
    let idleTimer = 0;
    const deferUi = () => {
      setTranslationUiDeferReason("shell", true);
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        setTranslationUiDeferReason("shell", false);
      }, 220);
    };
    el.addEventListener("pointerdown", deferUi);
    el.addEventListener("keydown", deferUi);
    return () => {
      el.removeEventListener("pointerdown", deferUi);
      el.removeEventListener("keydown", deferUi);
      window.clearTimeout(idleTimer);
      setTranslationUiDeferReason("shell", false);
    };
  }, []);

  useEffect(() => {
    if (!resizing) return;

    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const next = clampSidebarWidth(drag.startWidth + (event.clientX - drag.startX));
      draftWidthRef.current = next;
      setDraftWidth(next);
    };

    const onUp = () => {
      const width = draftWidthRef.current;
      dragRef.current = null;
      setResizing(false);
      if (width != null) {
        setDisplaySettings({ sidebarWidth: clampSidebarWidth(width) });
        setDraftWidth(null);
      }
      document.body.style.removeProperty("cursor");
      document.body.style.removeProperty("user-select");
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [resizing, setDisplaySettings]);

  const onResizePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      dragRef.current = { startX: event.clientX, startWidth: sidebarWidth };
      draftWidthRef.current = sidebarWidth;
      setDraftWidth(sidebarWidth);
      setResizing(true);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    },
    [sidebarWidth]
  );

  const onResizeDoubleClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      setDraftWidth(null);
      setDisplaySettings({ sidebarWidth: DEFAULT_SIDEBAR_WIDTH });
    },
    [setDisplaySettings]
  );

  const modeClass =
    sidebarMode === "expanded" ? styles.sidebarExpanded : sidebarMode === "auto" ? styles.sidebarAuto : "";

  return (
    <div
      ref={sidebarRef}
      className={styles.rail}
      data-sidebar-mode={sidebarMode}
      data-sidebar-drop-ready={pointerOverSidebar || undefined}
      data-sidebar-resizing={resizing || undefined}
      style={
        {
          "--sidebar-expanded-w": `${sidebarWidth}px`,
        } as React.CSSProperties
      }
    >
      <div
        className={`${styles.shell} ${modeClass} ${pointerOverSidebar ? styles.sidebarDropReady : ""} ${resizing ? styles.sidebarResizing : ""}`}
      >
        <aside className={styles.sidebar} ref={asideRef}>
          <div
            className={styles.resizeHandle}
            role="separator"
            aria-orientation="vertical"
            aria-label="サイドバーの幅を変更"
            title="ドラッグで幅を変更 · ダブルクリックで戻す"
            onPointerDown={onResizePointerDown}
            onDoubleClick={onResizeDoubleClick}
          />

          {/* Title bar controls, portaled above the drag band and outside the rail stacking context. */}
          {createPortal(
            <>
              <div className={styles.titleControls} data-titlebar-left>
              {!narrow && (
                <button
                  type="button"
                  className={styles.brandToggle}
                  onClick={() => {
                    setDisplaySettings({ sidebarMode: storedMode === "expanded" ? "auto" : "expanded" });
                  }}
                  title={storedMode === "expanded" ? "サイドバーを畳む" : "サイドバーを開く"}
                  aria-label={storedMode === "expanded" ? "サイドバーを畳む" : "サイドバーを開く"}
                >
                  {storedMode === "expanded" ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
                </button>
              )}
                <button
                  type="button"
                  className={styles.historyButton}
                  onClick={() => navigate(-1)}
                  disabled={!canGoBack}
                  title="戻る (⌘[)"
                  aria-label="戻る"
                >
                  <ChevronLeft size={18} />
                </button>
                <button
                  type="button"
                  className={styles.historyButton}
                  onClick={() => navigate(1)}
                  disabled={!canGoForward}
                  title="進む (⌘])"
                  aria-label="進む"
                >
                  <ChevronRight size={18} />
                </button>
              </div>
              <label data-titlebar-right className={`${styles.search} ${styles.titleSearch}`} title={`${searchScope}を検索 (${searchShortcut})`}>
                <input
                  id="library-search"
                  type="search"
                  placeholder={`${searchScope}を検索`}
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  className={styles.searchInput}
                  aria-label={`${searchScope}を検索`}
                  data-testid="library-search"
                />
                {searchQuery ? <SearchExpansionButton query={searchQuery} /> : null}
                {searchQuery ? (
                  <button
                    type="button"
                    className={styles.searchClear}
                    aria-label="検索をクリア"
                    // Keep focus in the input so the user can type again right away.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onSearchChange("");
                      document.getElementById("library-search")?.focus();
                    }}
                  >
                    <X size={14} />
                  </button>
                ) : (
                  <span className={styles.searchIcon} aria-hidden="true">
                    <Search size={14} />
                  </span>
                )}
              </label>
            </>,
            document.body
          )}

          <div className={styles.scroll}>
            <section className={styles.section}>
              <h2 className={styles.sectionTitle}>
                <span className={styles.label}>ワークスペース</span>
                <button
                  type="button"
                  className={styles.sectionAdd}
                  onClick={onNewWorkspace}
                  title="新規フォルダ"
                  aria-label="新規フォルダ"
                >
                  <Plus size={14} />
                </button>
              </h2>
              <WorkspaceTree
                nodes={workspaceNodes}
                activeNodeId={activeNodeId}
                dropTargetId={dropTargetId}
                draggingPaperId={draggingPaperId}
                onDelete={onDeleteNode}
                onNewChild={onNewChild}
                onAddPaper={onAddPaperToWorkspace}
                initialCollapsedIds={initialCollapsedIds}
              />
            </section>

            <section className={styles.section}>
              <h2 className={styles.sectionTitle}>
                <span className={styles.label}>ライブラリ</span>
              </h2>
              <nav className={styles.nav}>
                <LibItem
                  to="/"
                  panePath={panePath}
                  icon={<Library size={16} />}
                  label="すべての論文"
                  inactive={tagActive}
                  onNavigate={() => setLibraryFilter({ tag: null })}
                />
                <LibItem
                  to="/inbox"
                  panePath={panePath}
                  icon={<Inbox size={16} />}
                  label="インボックス"
                  badge={inboxCount > 0 ? inboxCount : undefined}
                  inboxDrop
                  dropTarget={dropTargetId === INBOX_DROP_ID}
                  preventNav={Boolean(draggingPaperId)}
                />
                <LibItem to="/favorites" panePath={panePath} icon={<Star size={16} />} label="お気に入り" tone="favorite" />
                <LibItem to="/trash" panePath={panePath} icon={<Trash2 size={16} />} label="ゴミ箱" tone="danger" />
              </nav>
            </section>

            <NotesSection panePath={panePath} />

            {allTags.length > 0 ? (
              <section className={styles.section}>
                <h2 className={styles.sectionTitle}>
                  <span className={styles.label}>タグ</span>
                </h2>
                {/* Collapsed rail: one tag icon stands in for the chips. */}
                <nav className={`${styles.nav} ${styles.tagRail}`}>
                  <LibItem
                    to="/"
                    panePath={panePath}
                    icon={<Tag size={16} />}
                    label={tagActive && tagFilter ? tagFilter : "タグ"}
                    inactive={!tagActive}
                    preventNav={Boolean(draggingPaperId)}
                  />
                </nav>
                <div className={styles.tagChips} data-testid="sidebar-tags">
                  {allTags.map((tag) => {
                    const selected = tagActive && tagFilter === tag;
                    return (
                      <NavLink
                        key={tag}
                        to="/"
                        end
                        className={`${styles.tagChip} ${selected ? styles.tagChipActive : ""}`}
                        style={tagColorStyle(tagColors[tag.toLocaleLowerCase()])}
                        data-colored={tagColors[tag.toLocaleLowerCase()] ? "" : undefined}
                        aria-current={selected ? "page" : false}
                        title={tag}
                        onContextMenu={(event) => openTagMenu(event, tag)}
                        onClick={(event) => {
                          if (draggingPaperId) {
                            event.preventDefault();
                            return;
                          }
                          if (openInFocusedSplitPane("/")) event.preventDefault();
                          setLibraryFilter({ tag: selected ? null : tag });
                        }}
                      >
                        <span className={styles.tagChipHash} aria-hidden="true">
                          #
                        </span>
                        {tag}
                      </NavLink>
                    );
                  })}
                </div>
              </section>
            ) : null}
          </div>

          {showSettings ? (
            <div className={styles.footer}>
              <NavLink
                to="/settings"
                className={({ isActive }) =>
                  `${styles.item} ${styles.footerButton} ${isActive ? styles.active : ""}`
                }
                title="設定"
                onClick={(event) => {
                  if (draggingPaperId) event.preventDefault();
                }}
              >
                <span className={styles.iconSlot}>
                  <Settings size={16} />
                </span>
                <span className={styles.itemLabel}>設定</span>
              </NavLink>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function LibItem({
  to,
  panePath,
  icon,
  label,
  badge,
  inboxDrop,
  dropTarget,
  preventNav,
  inactive,
  tone,
  onNavigate,
}: {
  to: string;
  /** Path shown in the pane the sidebar drives (the focused split pane, else the route). */
  panePath: string;
  icon: React.ReactNode;
  label: string;
  badge?: number;
  inboxDrop?: boolean;
  dropTarget?: boolean;
  preventNav?: boolean;
  /** Same route, different filter: suppress NavLink's route-based active state. */
  inactive?: boolean;
  /** Selected-row icon colour: favorites yellow, trash red (pill stays neutral gray). */
  tone?: "favorite" | "danger";
  onNavigate?: () => void;
}) {
  const toneClass = tone === "favorite" ? styles.toneFavorite : tone === "danger" ? styles.toneDanger : "";
  const active = panePath === to && !inactive;
  return (
    <NavLink
      to={to}
      data-inbox-drop={inboxDrop ? "" : undefined}
      className={`${styles.item} ${toneClass} ${active ? styles.active : ""} ${dropTarget ? styles.dropTarget : ""}`}
      aria-current={active ? "page" : false}
      title={label}
      onClick={(event) => {
        if (preventNav) {
          event.preventDefault();
          return;
        }
        if (openInFocusedSplitPane(to)) event.preventDefault();
        onNavigate?.();
      }}
    >
      <span className={styles.iconSlot}>{icon}</span>
      <span className={styles.itemLabel}>{label}</span>
      {badge !== undefined && <span className={styles.badge}>{badge}</span>}
    </NavLink>
  );
}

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

/** Notes from the connected stores (app-local Markdown for now). Opening one works like a paper tab. */
function NotesSection({ panePath }: { panePath: string }) {
  const notes = useNoteStore((state) => state.notes);
  const loaded = useNoteStore((state) => state.loaded);
  const navigate = useNavigate();
  useEffect(() => {
    if (!loaded) void useNoteStore.getState().refresh();
  }, [loaded]);
  const paneTab = tabForPath(panePath);
  const onNewNote = async () => {
    let note;
    try {
      note = await useNoteStore.getState().createNote();
    } catch (error) {
      showToast({ kind: "error", message: error instanceof Error ? error.message : "ノートを作成できませんでした" });
      return;
    }
    const to = tabPath(noteTab(note.id));
    if (!openInFocusedSplitPane(to)) navigate(to);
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
          {group.notes.map((note) => {
            const to = tabPath(noteTab(note.id));
            return (
              <LibItem
                key={note.id}
                to={to}
                panePath={paneTab === noteTab(note.id) ? to : panePath}
                icon={<Notebook size={16} />}
                label={note.title}
              />
            );
          })}
        </nav>
      ))}
    </section>
  );
}

/** What the title bar search covers on the current route. */
export function searchScopeLabel(pathname: string, nodes: WorkspaceNode[]): string {
  if (pathname.startsWith("/reader/")) return "この論文";
  if (pathname === "/inbox") return "インボックス";
  if (pathname === "/favorites") return "お気に入り";
  const project = pathname.match(/^\/project\/([^/]+)/);
  if (project) return nodes.find((n) => n.id === decodeURIComponent(project[1]))?.name ?? "ワークスペース";
  return "ライブラリ";
}
