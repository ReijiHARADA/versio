import { useTagColors } from "../../stores/tagColors";
import { openTagMenu } from "../library/TagMenu";
import { tagColorStyle } from "../../domain/labelColors";
import { useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { NavLink, useLocation } from "react-router-dom";
import {
  AltArrowLeftIcon as ChevronLeft,
  AltArrowRightIcon as ChevronRight,
  InboxIcon as Inbox,
  LibraryIcon as Library,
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
import { useAppStore } from "../../stores/appStore";
import {
  INBOX_DROP_ID,
  usePaperDragStore,
} from "../../stores/paperDragStore";
import { WorkspaceTree } from "./WorkspaceTree";
import { NotesSection } from "./NotesSection";
import { useLibraryCache } from "../../stores/libraryCache";
import { openInFocusedSplitPane, splitTabPath, useSplitView } from "../../stores/splitViewStore";
import { SearchExpansionButton } from "./SearchExpansionButton";
import styles from "./AppSidebar.module.css";
import { useSelectionSlide } from "./useSelectionSlide";
import { searchScopeLabel } from "./searchScopeLabel";
import { useHistoryNavigation } from "./hooks/useHistoryNavigation";
import { useInteractionDefersTranslation } from "./hooks/useInteractionDefersTranslation";
import { useNarrowWindow } from "./hooks/useNarrowWindow";
import { usePaperDragOver } from "./hooks/usePaperDragOver";
import { useSidebarResize } from "./hooks/useSidebarResize";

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
  const narrow = useNarrowWindow();
  // Hover-to-open only in narrow windows; a wide window is either pinned open or collapsed.
  const sidebarMode = narrow ? "auto" : storedMode === "expanded" ? "expanded" : "collapsed";
  const setDisplaySettings = useAppStore((state) => state.setDisplaySettings);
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
  const { canGoBack, canGoForward, goBack, goForward } = useHistoryNavigation();
  // The search follows the pane it drives (the left one while split and focused there).
  const searchScope = searchScopeLabel(panePath, workspaceNodes);
  const searchShortcut = panePath.startsWith("/reader/") ? "⌘F" : "⌘K";
  const draggingPaperId = usePaperDragStore((state) => state.draggingPaperId);
  const dropTargetId = usePaperDragStore((state) => state.dropTargetId);
  const pointerOverSidebar = usePaperDragOver(sidebarRef);
  useInteractionDefersTranslation(sidebarRef);
  const {
    width: sidebarWidth,
    resizing,
    onPointerDown: onResizePointerDown,
    onDoubleClick: onResizeDoubleClick,
  } = useSidebarResize();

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
                  onClick={goBack}
                  disabled={!canGoBack}
                  title="戻る (⌘[)"
                  aria-label="戻る"
                >
                  <ChevronLeft size={18} />
                </button>
                <button
                  type="button"
                  className={styles.historyButton}
                  onClick={goForward}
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
