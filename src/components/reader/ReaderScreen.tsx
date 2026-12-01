import { useEffect, useRef, useCallback, useMemo, useState } from "react";
import { useSearchDrivesPane } from "../shell/splitPaneContext";
import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import { INSPECTOR_ON_GROUND_QUERY, INSPECTOR_SLOT_ID, SPLIT_INSPECTOR_SLOT_ID } from "../shell/inspectorSlot";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeftIcon as ArrowLeft,
  Tuning2Icon as Settings2,
  FileSendIcon as FileUp,
  PanelLeftIcon as PanelLeft,
  PanelRightIcon as PanelRight,
} from "@solar-icons/react/linear";
import { useAppStore } from "../../stores/appStore";
import { useSplitView } from "../../stores/splitViewStore";
import { useLibraryCache } from "../../stores/libraryCache";
import {
  createBlockUpdateBatcher,
  setTranslationUiScrollPaused,
} from "../../utils/batchBlockUpdates";
import type { FigureMetadata, PaperBlock, Section, TableMetadata } from "../../types/paper";
import { upsertBlock } from "../../utils/mergePaperData";
import { displayPaperTitle } from "../../services/translation/quality";
import { useProjectStore } from "../../stores/projectStore";
import { workspaceAncestorPath } from "../../data/workspace/tree";
import { LIBRARY_SEGMENT, PathPrefix, type PathSegment } from "../workspace/PathPrefix";
import { openSourcePdf } from "../../services/sourcePdf";
import { PaperContent, type ReaderContentHandle } from "./PaperContent";
import { ExportDialog } from "./ExportDialog";
import { iconSize } from "../../styles/iconTokens";
import { Outline } from "./Outline";
import { DisplaySettingsPanel } from "./DisplaySettingsPanel";
import { SearchBar, SearchResults, findSearchResults } from "./SearchPanel";
import { ReaderInspector } from "./ReaderInspector";
import { PaperInfoPanel } from "./info/PaperInfoPanel";
import { NotesPanel } from "./notes/NotesPanel";
import { GlossaryPanel } from "./GlossaryPanel";
import { MemoPopover } from "./memo/MemoPopover";
import { useTextSelection } from "./selection/useTextSelection";
import {
  resolveReaderInspector,
  type ReaderInspectorState,
  type ReaderInspectorView,
} from "../../utils/readerRightPanel";
import { useReaderDocument } from "./hooks/useReaderDocument";
import { useReaderGlossary } from "./hooks/useReaderGlossary";
import { useReaderSearch } from "./hooks/useReaderSearch";
import { useReaderAnnotations } from "./hooks/useReaderAnnotations";
import { useReaderExport } from "./hooks/useReaderExport";
import { useReaderTranslationResume } from "./hooks/useReaderTranslationResume";
import { useReaderReadingPosition } from "./hooks/useReaderReadingPosition";
import styles from "./ReaderScreen.module.css";
import { Presence, MotionAside, MOTION_EXIT_PANE_MS } from "../ui/Presence";
import motion from "../../styles/motion.module.css";
import { SelectionHighlightOverlay } from "./selection/SelectionHighlightOverlay";
import { useCitationDragSource, type CitationGrab } from "./selection/useCitationDragSource";
import { correspondingOriginal, type NoteCitation } from "../../services/notes/citation";
import { useReaderJump } from "../../stores/readerJumpStore";

const EMPTY_BLOCKS: PaperBlock[] = [];

/** The caption as the Reader shows it ("Figure 2 …"), instead of the block text that can carry table cells. */
function figureCaption(block: PaperBlock): { text: string; original: string | null } | null {
  const meta = (block.metadata ?? {}) as Partial<FigureMetadata & TableMetadata>;
  const label = String(meta.figureNumber ?? meta.tableNumber ?? "").trim();
  const ja = meta.captionTranslated?.trim();
  const en = meta.captionOriginal?.trim();
  const join = (caption: string) => (label && !caption.startsWith(label) ? `${label} ${caption}` : caption);
  if (!ja && !en) return null;
  return { text: join(ja || en!), original: ja && en ? join(en) : null };
}

/** The picture (or, for a table without one, the cells) a figure citation carries into a note. */
function figureSource(block: PaperBlock): { image: string | null; tableRows: string[][] | null } {
  const meta = (block.metadata ?? {}) as Partial<FigureMetadata & TableMetadata>;
  const image = typeof meta.imageUrl === "string" && meta.imageUrl && !/^https?:/.test(meta.imageUrl) ? meta.imageUrl : null;
  const rows = !image && block.type === "table" && Array.isArray(meta.tableRows)
    ? meta.tableRows.filter((row) => Array.isArray(row) && row.length > 0).map((row) => row.map((c) => c?.text ?? ""))
    : [];
  return { image, tableRows: rows.length ? rows : null };
}
const EMPTY_SECTIONS: Section[] = [];

function placeInspector(panel: ReactNode, slot: HTMLElement | null): ReactNode {
  return slot ? createPortal(panel, slot) : panel;
}

type ReaderScreenProps = {
  /** Set by the split pane; the routed Reader reads `:paperId` from the URL. */
  paperId?: string;
  /** Present in the split pane: called when its paper is gone (the pane has no back button). */
  onClosePane?: () => void;
};

export function ReaderScreen({ paperId: paneId, onClosePane }: ReaderScreenProps = {}) {
  const navigate = useNavigate();
  const params = useParams<{ paperId: string }>();
  const inPane = paneId !== undefined;
  // In split view the title bar search drives the pane the user last worked in.
  const searchDrivesPane = useSearchDrivesPane();
  const paperId = inPane ? paneId : params.paperId;
  const [searchParams] = useSearchParams();
  const papers = useLibraryCache((s) => s.papers);
  const workspaceNodes = useProjectStore((state) => state.workspaceNodes);
  const memberships = useProjectStore((state) => state.memberships);
  const displaySettings = useAppStore((s) => s.displaySettings);
  const updatePaper = useLibraryCache((s) => s.updatePaper);
  const setSectionsInStore = useLibraryCache((s) => s.setSections);
  const setBlocksInStore = useLibraryCache((s) => s.setBlocks);
  const updateBlockInStore = useLibraryCache((s) => s.updateBlock);
  const storeSections = useLibraryCache((s) =>
    paperId ? s.sections[paperId] ?? EMPTY_SECTIONS : EMPTY_SECTIONS
  );
  const storeBlocks = useLibraryCache((s) =>
    paperId ? s.blocks[paperId] ?? EMPTY_BLOCKS : EMPTY_BLOCKS
  );

  // The split pane is half a card wide, so it starts with the outline hidden.
  const [showOutline, setShowOutline] = useState(!inPane);
  // Each half of a split card is narrow: the main pane folds its outline when a split opens.
  const splitOpen = useSplitView((state) => state.tab != null);
  useEffect(() => {
    if (splitOpen && !inPane) setShowOutline(false);
  }, [splitOpen, inPane]);
  const [showSettings, setShowSettings] = useState(false);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const [activeSection, setActiveSection] = useState<string | null>(null);
  // Wide windows draw the inspector on the ground beside the card (AppShell slot, present only after the
  // first commit); narrow ones keep it inside the card as an overlay so it never covers the toolbar.
  // The split pane keeps its inspector inside its own half; only the main pane uses the ground.
  const [inspectorSlot, setInspectorSlot] = useState<HTMLElement | null>(() =>
    window.matchMedia(INSPECTOR_ON_GROUND_QUERY).matches ? document.getElementById(inPane ? SPLIT_INSPECTOR_SLOT_ID : INSPECTOR_SLOT_ID) : null
  );
  const [wideAtMount] = useState(() => window.matchMedia(INSPECTOR_ON_GROUND_QUERY).matches);
  const setDisplaySettings = useAppStore((s) => s.setDisplaySettings);
  // The split pane's inspector is its own (starts closed) so it never toggles the main pane's.
  const [paneInspector, setPaneInspector] = useState<ReaderInspectorState>(() => ({
    ...resolveReaderInspector(displaySettings.readerInspector, false),
    open: false,
  }));
  const inspector = inPane ? paneInspector : resolveReaderInspector(displaySettings.readerInspector, wideAtMount);
  const inspectorRef = useRef(inspector);
  inspectorRef.current = inspector;
  const setInspector = useCallback(
    (update: (current: ReaderInspectorState) => ReaderInspectorState) => {
      if (inPane) setPaneInspector(update(inspectorRef.current));
      else setDisplaySettings({ readerInspector: update(inspectorRef.current) });
    },
    [inPane, setDisplaySettings]
  );
  useEffect(() => {
    const wide = window.matchMedia(INSPECTOR_ON_GROUND_QUERY);
    const slotId = inPane ? SPLIT_INSPECTOR_SLOT_ID : INSPECTOR_SLOT_ID;
    const sync = () => setInspectorSlot(wide.matches ? document.getElementById(slotId) : null);
    sync();
    wide.addEventListener("change", sync);
    return () => wide.removeEventListener("change", sync);
  }, [inPane]);

  const contentRef = useRef<HTMLDivElement>(null);
  const paperContentRef = useRef<ReaderContentHandle>(null);
  const storeBlocksRef = useRef(storeBlocks);
  const setBlocksRef = useRef(setBlocksInStore);
  setBlocksRef.current = setBlocksInStore;
  const blockBatcherRef = useRef<ReturnType<typeof createBlockUpdateBatcher> | null>(null);
  if (blockBatcherRef.current == null) {
    blockBatcherRef.current = createBlockUpdateBatcher((id, batch) => {
      setBlocksRef.current(id, (prev) => batch.reduce((acc, block) => upsertBlock(acc, block), prev));
    });
  }

  useEffect(() => {
    if (blockBatcherRef.current == null) {
      blockBatcherRef.current = createBlockUpdateBatcher((id, batch) => {
        setBlocksRef.current(id, (prev) => batch.reduce((acc, block) => upsertBlock(acc, block), prev));
      });
    }
    const batcher = blockBatcherRef.current;
    return () => {
      batcher.dispose();
      if (blockBatcherRef.current === batcher) blockBatcherRef.current = null;
    };
  }, []);

  // Defer streaming translation patches while the user is scrolling the body.
  const paper = papers.find((p) => p.id === paperId);

  const { isLoading, hasSourcePdf } = useReaderDocument(paperId);
  const { glossary, setGlossary } = useReaderGlossary(paperId);

  useEffect(() => {
    if (isLoading) return;
    const root = contentRef.current;
    if (!root) return;
    let idleTimer = 0;
    const onScroll = () => {
      setTranslationUiScrollPaused(true);
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        setTranslationUiScrollPaused(false);
      }, 140);
    };
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      root.removeEventListener("scroll", onScroll);
      window.clearTimeout(idleTimer);
      setTranslationUiScrollPaused(false);
    };
  }, [isLoading]);

  // Selected text or a figure dragged out of the paper becomes a citation in a note.
  const toCitation = useCallback(
    (grab: CitationGrab): NoteCitation | null => {
      if (!paper) return null;
      const block = storeBlocks.find((b) => b.id === grab.blockId);
      if (!block) return null;
      const caption = block.translated?.trim() || block.original?.trim() || "";
      const text = grab.kind === "text" ? grab.text : caption || (block.type === "table" ? "表" : "図");
      const fromTranslation = grab.kind === "text" ? grab.fromTranslation : Boolean(block.translated?.trim());
      return {
        paperId: paper.id,
        blockId: block.id,
        kind: grab.kind,
        text,
        original:
          fromTranslation && block.original
            ? grab.kind === "text" && block.translated
              ? correspondingOriginal(block.translated, block.original, grab.text)
              : block.original
            : null,
        page: block.pageStart || null,
        ...(grab.kind === "figure" ? figureSource(block) : {}),
        ...(grab.kind === "figure" ? figureCaption(block) : {}),
        title: paper.titleOriginal ?? paper.titleTranslated ?? "",
        authors: paper.authors ?? [],
        year: paper.year ?? null,
        doi: paper.doi ?? null,
      };
    },
    [paper, storeBlocks]
  );

  // A citation link in a note asked to show a block of this paper.
  const jump = useReaderJump((state) => (state.jump?.paperId === paperId ? state.jump : null));
  useEffect(() => {
    if (!jump || isLoading) return;
    let cancelled = false;
    void (async () => {
      await paperContentRef.current?.ensureBlockMounted(jump.blockId);
      // After the reading position restore, which would scroll away again.
      await new Promise((resolve) => window.setTimeout(resolve, 350));
      if (cancelled) return;
      useReaderJump.getState().clearJump(jump.nonce);
      const element = document.getElementById(`block-${jump.blockId}`);
      if (!element) return;
      element.scrollIntoView({ block: "center", behavior: "smooth" });
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const tint = getComputedStyle(document.documentElement).getPropertyValue("--color-accent-light").trim();
        element.animate([{ backgroundColor: tint }, { backgroundColor: "transparent" }], { duration: 1800, easing: "ease-out" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [jump, isLoading]);

  const { result: selectionResult, dismiss: dismissSelection } = useTextSelection(
    contentRef,
    !isLoading
  );

  const activeWorkspace = useMemo(() => {
    const qid = searchParams.get("workspace");
    if (qid) return workspaceNodes.find((node) => node.id === qid) ?? null;
    if (!paperId) return null;
    const links = memberships.filter((m) => m.paperId === paperId);
    if (links.length === 1) return workspaceNodes.find((node) => node.id === links[0].nodeId) ?? null;
    return null;
  }, [searchParams, workspaceNodes, memberships, paperId]);

  const workspacePath = useMemo(
    () => workspaceAncestorPath(workspaceNodes, activeWorkspace?.id),
    [workspaceNodes, activeWorkspace?.id]
  );
  // Folders the paper was opened from, or the library for a paper outside any folder.
  const pathSegments = useMemo(
    (): PathSegment[] =>
      workspacePath.length > 0
        ? workspacePath.map((folder) => ({ key: folder.id, label: folder.name, to: `/project/${folder.id}` }))
        : [LIBRARY_SEGMENT],
    [workspacePath]
  );

  const annotationWorkspaceNodeId = searchParams.get("workspace")
    ? activeWorkspace?.id ?? null
    : null;

  useEffect(() => {
    storeBlocksRef.current = storeBlocks;
  }, [storeBlocks]);

  const {
    showSearch,
    searchQuery,
    searchHitIndex,
    searchHitCount,
    applySearchHits,
    handleSearchResultClick,
    handleSearchClose,
  } = useReaderSearch({ contentRef, paperContentRef, storeBlocks, enabled: searchDrivesPane });

  const {
    annotations,
    activeAnnotationIds,
    flashAnnotationIds,
    memoSurface,
    draftHighlight,
    setMemoSurface,
    closeMemoSurface,
    handleSaveDraft,
    handleSaveEdit,
    handleSelectAnnotation,
    handleHighlightClick,
    handleDeleteAnnotation,
  } = useReaderAnnotations({
    paperId,
    isLoading,
    storeBlocks,
    storeBlocksRef,
    contentRef,
    paperContentRef,
    selectionResult,
    dismissSelection,
    annotationWorkspaceNodeId,
  });
  // Selecting translated text opens the memo composer, which swaps the selection for a draft
  // highlight; that highlight stays draggable into a note.
  useCitationDragSource(
    contentRef,
    toCitation,
    !isLoading,
    memoSurface?.mode === "compose"
      ? { blockId: memoSurface.selection.blockId, text: memoSurface.selection.selectedText }
      : null
  );

  const {
    showExport,
    setShowExport,
    exportBusy,
    exportStatus,
    exportError,
    epubSyncFolder,
    setExportStatus,
    setExportError,
    handleExport,
  } = useReaderExport(paperId);

  useReaderTranslationResume({
    paperId,
    isLoading,
    blockBatcherRef,
    updatePaper,
    setSectionsInStore,
  });

  useReaderReadingPosition({
    paperId,
    paper,
    isLoading,
    contentRef,
    paperContentRef,
    storeBlocks,
    storeSections,
    updatePaper,
  });

  const handleBlockUpdated = useCallback(
    (updatedBlock: PaperBlock) => {
      if (!paperId) return;
      updateBlockInStore(paperId, updatedBlock.id, updatedBlock);
    },
    [paperId, updateBlockInStore]
  );

  useEffect(() => {
    if (!paper && paperId && !isLoading) {
      if (onClosePane) onClosePane();
      else navigate("/");
    }
  }, [paper, paperId, navigate, isLoading, onClosePane]);

  const handleOpenSourcePdf = useCallback(
    async (page?: number) => {
      if (!paperId) return;
      try {
        await openSourcePdf({ paperId, page });
      } catch (e) {
        console.error("Failed to open source PDF:", e);
      }
    },
    [paperId]
  );
  const openBlockSourcePdf = useCallback(
    (block: PaperBlock) => {
      void handleOpenSourcePdf(block.pageStart);
    },
    [handleOpenSourcePdf]
  );
  const openGlossaryInspector = useCallback(() => {
    setInspector(() => ({ open: true, tab: "glossary" }));
  }, [setInspector]);
  // While ⌘F search has a query, the inspector gains a transient 検索 tab. It opens on its own only
  // where the inspector sits beside the card (or is already open), so narrow windows never hide hits.
  const searchActive = showSearch && searchQuery.length >= 2;
  const [searchView, setSearchView] = useState(false);
  const searchAutoOpenRef = useRef(false);
  searchAutoOpenRef.current = inspector.open || inspectorSlot != null;
  useEffect(() => {
    setSearchView(searchActive && searchAutoOpenRef.current);
  }, [searchActive]);
  const inspectorView: ReaderInspectorView = searchActive && searchView ? "search" : inspector.tab;
  const inspectorVisible = inspector.open || inspectorView === "search";
  const showInspectorTab = useCallback(
    (tab: ReaderInspectorView) => {
      if (tab === "search") {
        setSearchView(true);
        return;
      }
      setSearchView(false);
      setInspector(() => ({ open: true, tab }));
    },
    [setInspector]
  );
  // Hits in hidden original text are not in the DOM count; the bar still needs to say they exist.
  const searchResultCount = useMemo(
    () => (showSearch ? findSearchResults(storeBlocks, storeSections, searchQuery).length : 0),
    [showSearch, storeBlocks, storeSections, searchQuery]
  );
  const workspaceNames = useMemo(() => {
    const ids = new Set(memberships.filter((m) => m.paperId === paperId).map((m) => m.nodeId));
    return workspaceNodes.filter((node) => ids.has(node.id)).map((node) => node.name);
  }, [memberships, workspaceNodes, paperId]);

  if (isLoading) {
    return (
      <div className={styles.container}>
        <div className={styles.loading}>読み込み中...</div>
      </div>
    );
  }

  if (!paper) {
    return (
      <div className={styles.container}>
        <div className={styles.loading}>
          論文が見つかりません。
          <br />
          <button onClick={() => navigate("/")}>ライブラリに戻る</button>
        </div>
      </div>
    );
  }

  const handleBackClick = () => {
    if (activeWorkspace) {
      navigate(`/project/${activeWorkspace.id}`);
      return;
    }
    navigate("/");
  };

  const handleSectionClick = (sectionId: string) => {
    setActiveSection(sectionId);
    void paperContentRef.current?.scrollToSection(sectionId);
  };

  const contentStyle = {
    "--content-font-size": `${displaySettings.fontSize}px`,
    "--content-line-height": displaySettings.lineHeight,
    "--content-max-width": `${displaySettings.contentWidth}px`,
  } as React.CSSProperties;

  return (
    <div className={styles.container} data-testid="reader-screen" aria-label="リーダー">
      <header className={styles.header} data-tauri-drag-region>
        <div className={styles.headerLeft}>
          {/* The split pane has no back / close button: the split ends when one side runs out of tabs. */}
          {!onClosePane && (
            <button
              className={styles.iconButton}
              onClick={handleBackClick}
              title={activeWorkspace ? "フォルダに戻る" : "ライブラリに戻る"}
              aria-label={activeWorkspace ? "フォルダに戻る" : "ライブラリに戻る"}
            >
              <ArrowLeft size={iconSize.md} />
            </button>
          )}
          <div className={styles.titleArea}>
            <PathPrefix segments={pathSegments} />
            <h1 className={styles.title} title={displayPaperTitle(paper)}>
              {displayPaperTitle(paper)}
            </h1>
          </div>
        </div>
        <div className={styles.headerRight} data-inspector-follow="edge">
          <button
            className={styles.iconButton}
            onClick={() => setShowOutline((value) => !value)}
            aria-label={showOutline ? "目次を隠す" : "目次を表示"}
            data-tooltip={showOutline ? "目次を隠す" : "目次を表示"}
          >
            <PanelLeft size={iconSize.md} />
          </button>
          <button
            ref={settingsButtonRef}
            className={`${styles.iconButton} ${showSettings ? styles.active : ""}`}
            onClick={() => setShowSettings(!showSettings)}
            aria-label="表示設定"
            data-tooltip="表示設定"
          >
            <Settings2 size={iconSize.md} />
          </button>
          <button
            className={`${styles.iconButton} ${showExport ? styles.active : ""}`}
            aria-label="書き出す"
            data-tooltip="書き出す"
            data-testid="export-open"
            onClick={() => {
              setShowExport(true);
              setExportStatus(null);
              setExportError(null);
            }}
          >
            <FileUp size={iconSize.md} />
          </button>
          <button
            className={`${styles.iconButton} ${inspectorVisible ? styles.active : ""}`}
            onClick={() => {
              setSearchView(false);
              setInspector((current) => ({ ...current, open: !inspectorVisible }));
            }}
            aria-label={inspectorVisible ? "インスペクタを隠す" : "インスペクタを表示"}
            aria-pressed={inspectorVisible}
            data-tooltip={inspectorVisible ? "インスペクタを隠す" : "インスペクタを表示"}
          >
            <PanelRight size={iconSize.md} />
          </button>
        </div>
      </header>

      <div className={styles.main}>
        <Presence exitMs={MOTION_EXIT_PANE_MS}>{showOutline && (
          <MotionAside className={`${styles.sidebar} ${motion.slideLeft}`}>
            <Outline
              sections={storeSections}
              activeSection={activeSection}
              onSectionClick={handleSectionClick}
            />
          </MotionAside>
        )}</Presence>

        <main
          className={styles.content}
          style={contentStyle}
          ref={contentRef}
          data-testid="reader-body"
          data-inspector-follow="center"
          aria-label="論文本文"
        >
          <SelectionHighlightOverlay containerRef={contentRef} />
          <PaperContent
            ref={paperContentRef}
            paper={paper}
            sections={storeSections}
            blocks={storeBlocks}
            scrollContainerRef={contentRef}
            onSectionVisible={setActiveSection}
            highlightText={searchQuery}
            onBlockUpdated={handleBlockUpdated}
            annotations={annotations}
            draftHighlight={draftHighlight}
            flashAnnotationIds={flashAnnotationIds}
            onHighlightClick={handleHighlightClick}
            onOpenSourcePdf={openBlockSourcePdf}
            glossaryEntries={glossary}
            onOpenGlossaryInspector={openGlossaryInspector}
          />
        </main>

        <Presence>{showSearch && (
          <SearchBar
            hitIndex={searchHitIndex}
            hitCount={searchHitCount}
            query={searchQuery}
            resultCount={searchResultCount}
            onClose={handleSearchClose}
            onStep={(delta) => applySearchHits({ delta, scroll: true })}
          />
        )}</Presence>

        <Presence exitMs={MOTION_EXIT_PANE_MS}>{inspectorVisible && placeInspector(
          <aside className={styles.rightPane}>
            <ReaderInspector
              tab={inspectorView}
              searchAvailable={searchActive}
              onTabChange={showInspectorTab}
            >
              {inspectorView === "info" && (
                <PaperInfoPanel
                  paper={paper}
                  blocks={storeBlocks}
                  sections={storeSections}
                  workspaceNames={workspaceNames}
                  annotationCount={annotations.length}
                  glossaryCount={glossary.length}
                  onOpenSourcePdf={hasSourcePdf ? () => void handleOpenSourcePdf() : undefined}
                />
              )}
              {inspectorView === "glossary" && <GlossaryPanel entries={glossary} onChange={setGlossary} />}
              {inspectorView === "notes" && (
                <NotesPanel
                  annotations={annotations}
                  activeIds={activeAnnotationIds}
                  onSelect={handleSelectAnnotation}
                  onDelete={(annotation) => void handleDeleteAnnotation(annotation)}
                />
              )}
              {inspectorView === "search" && (
                <SearchResults
                  blocks={storeBlocks}
                  sections={storeSections}
                  query={searchQuery}
                  onResultClick={handleSearchResultClick}
                />
              )}
            </ReaderInspector>
          </aside>,
          inspectorSlot
        )}</Presence>
      </div>

      <Presence>{memoSurface && (
        <MemoPopover
          mode={memoSurface.mode}
          boundsRef={contentRef}
          anchor={memoSurface.fallback}
          annotation={
            memoSurface.mode === "view" || memoSurface.mode === "edit"
              ? memoSurface.annotation
              : null
          }
          note={
            memoSurface.mode === "compose" || memoSurface.mode === "edit"
              ? memoSurface.note
              : ""
          }
          saving={
            memoSurface.mode === "compose" || memoSurface.mode === "edit"
              ? memoSurface.saving
              : false
          }
          error={
            memoSurface.mode === "compose" || memoSurface.mode === "edit"
              ? memoSurface.error
              : null
          }
          onNoteChange={(note) =>
            setMemoSurface((current) =>
              current && (current.mode === "compose" || current.mode === "edit")
                ? { ...current, note }
                : current
            )
          }
          onSave={() => {
            if (memoSurface.mode === "compose") void handleSaveDraft();
            if (memoSurface.mode === "edit") void handleSaveEdit();
          }}
          onCancel={closeMemoSurface}
          onEdit={() => {
            if (memoSurface.mode !== "view") return;
            setMemoSurface({
              mode: "edit",
              annotation: memoSurface.annotation,
              note: memoSurface.annotation.note,
              error: null,
              saving: false,
              fallback: memoSurface.fallback,
            });
          }}
          onDelete={() => {
            if (memoSurface.mode === "view" || memoSurface.mode === "edit") {
              void handleDeleteAnnotation(memoSurface.annotation);
            }
          }}
        />
      )}</Presence>

      <Presence>{showSettings && (
        <DisplaySettingsPanel
          anchor={settingsButtonRef.current?.getBoundingClientRect() ?? null}
          onClose={() => setShowSettings(false)}
        />
      )}</Presence>


      <ExportDialog
        open={showExport}
        busy={exportBusy}
        status={exportStatus}
        error={exportError}
        epubSyncFolder={epubSyncFolder}
        onClose={() => {
          if (!exportBusy) setShowExport(false);
        }}
        onExport={(values) => void handleExport(values)}
      />
    </div>
  );
}
