import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePaneSearchQuery } from "../shell/splitPaneContext";
import {
  FileTextIcon as FileText,
  RemoveFolderIcon as FolderX,
  RefreshIcon as Loader2,
  UploadIcon as Upload,
} from "@solar-icons/react/linear";
import { useNavigate, useParams } from "react-router-dom";
import { useSplitView } from "../../stores/splitViewStore";
import { folderTab } from "../../stores/paperTabsStore";
import { useLibraryCache } from "../../stores/libraryCache";
import { useProjectStore } from "../../stores/projectStore";
import { useImportJobStore, visibleImportJobs } from "../../stores/importJobStore";
import { usePaperDragStore } from "../../stores/paperDragStore";
import { useLibraryPaperSearch } from "../../hooks/useLibraryPaperSearch";
import { useFolderExport } from "../../hooks/useFolderExport";
import { collectDescendantIds, listChildWorkspaceNodes, workspaceAncestorPath } from "../../data/workspace/tree";
import { listPapersForWorkspace, removePaperFromWorkspace } from "../../services/projectService";
import { tryStartPdfImports } from "../../services/pdfImport";
import { LibraryPaperList } from "../library/LibraryPaperList";
import { PaperMenu } from "../library/PaperMenu";
import { useOpenPaper } from "../library/useOpenPaper";
import { useImportJobRecovery } from "../library/useImportJobRecovery";
import { useDeletePaper } from "../../hooks/useDeletePaper";
import { ExportDialog } from "../reader/ExportDialog";
import { WorkspaceFolderCard } from "./WorkspaceFolderCard";
import { useWorkspaceDrag } from "../shell/useWorkspaceDrag";
import { LibraryViewToggle, useLibraryView } from "../library/LibraryViewToggle";
import { LibrarySortMenu, useSortedPapers } from "../library/LibrarySortMenu";
import { TitleWithPath, WORKSPACE_SEGMENT, type PathSegment } from "../workspace/PathPrefix";
import type { Paper } from "../../types/paper";
import type { WorkspaceNode, WorkspacePaper } from "../../types/project";
import { AddPaperButton } from "../library/AddPaperButton";
import { PdfFileInput } from "../ui/PdfFileInput";
import styles from "./ProjectScreen.module.css";

function subtreePaperIds(
  nodeId: string,
  nodes: WorkspaceNode[],
  memberships: WorkspacePaper[]
): string[] {
  const ids = new Set([nodeId, ...collectDescendantIds(nodes, nodeId)]);
  return [
    ...new Set(memberships.filter((link) => ids.has(link.nodeId)).map((link) => link.paperId)),
  ];
}

/** Compatibility route component for /project/:id; every id is a WorkspaceNode. The split view's
 *  left card passes `nodeId` instead of the route; child folders then open in that card too. */
export function ProjectScreen({ nodeId: paneNodeId }: { nodeId?: string } = {}) {
  const params = useParams<{ projectId: string }>();
  const inPane = paneNodeId !== undefined;
  const nodeId = inPane ? paneNodeId : params.projectId;
  const navigate = useNavigate();
  const openPaper = useOpenPaper();
  const storePapers = useLibraryCache((state) => state.papers);
  const searchQuery = usePaneSearchQuery();
  const workspaceNodes = useProjectStore((state) => state.workspaceNodes);
  const memberships = useProjectStore((state) => state.memberships);
  const removeMembershipLocal = useProjectStore((state) => state.removeMembershipLocal);
  const importJobs = useImportJobStore((state) => state.jobs);
  const dropTargetId = usePaperDragStore((state) => state.dropTargetId);
  const draggingPaperId = usePaperDragStore((state) => state.draggingPaperId);
  // Folder tiles drag into another folder; the whole pane is a drop target for papers and folders
  // dragged from elsewhere (the other split pane, the sidebar).
  const folderDrag = useWorkspaceDrag(workspaceNodes, () => {});
  const paneDropTarget = Boolean(nodeId) && (dropTargetId === nodeId || folderDrag.drop?.id === nodeId);
  const { requestDelete } = useDeletePaper();
  const folderExport = useFolderExport();
  const view = useLibraryView();
  const jobs = useMemo(
    () => visibleImportJobs(importJobs, { workspaceNodeId: nodeId }),
    [importJobs, nodeId]
  );
  const node = workspaceNodes.find((item) => item.id === nodeId);
  const subtreeCount = useMemo(
    () => (nodeId ? subtreePaperIds(nodeId, workspaceNodes, memberships).length : 0),
    [memberships, nodeId, workspaceNodes]
  );
  const [nodePapers, setNodePapers] = useState<Paper[]>([]);
  const [loading, setLoading] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recovery = useImportJobRecovery({ fileInputRef });

  useEffect(() => {
    if (!nodeId) return;
    setLoading(true);
    void listPapersForWorkspace(nodeId).then(setNodePapers).finally(() => setLoading(false));
  }, [nodeId, memberships]);

  const projectBase = useMemo(() => {
    // Finder-like: only papers placed directly here; child folders show theirs as folder tiles.
    // The library cache has every live paper; the DB load covers a cache not filled yet.
    // Maps, not `find` per paper: 10000 papers made this 10^8 comparisons.
    const storeById = new Map(storePapers.map((paper) => [paper.id, paper]));
    const loadedById = new Map(nodePapers.map((paper) => [paper.id, paper]));
    const direct = new Set(memberships.filter((link) => link.nodeId === nodeId).map((link) => link.paperId));
    const papers: Paper[] = [];
    for (const id of direct) {
      const paper = storeById.get(id) ?? loadedById.get(id);
      if (paper && !paper.trashedAt) papers.push(paper);
    }
    return papers;
  }, [nodePapers, storePapers, memberships, nodeId]);
  const merged = useSortedPapers(useLibraryPaperSearch(projectBase, searchQuery));

  const childFolders = useMemo(() => {
    if (!nodeId) return [];
    const query = searchQuery.trim().toLowerCase();
    return listChildWorkspaceNodes(workspaceNodes, nodeId).filter(
      (item) => !query || item.name.toLowerCase().includes(query)
    );
  }, [nodeId, searchQuery, workspaceNodes]);

  // Folders above this one, or the sidebar section for a top-level folder.
  const parentSegments = useMemo((): PathSegment[] => {
    const parents = workspaceAncestorPath(workspaceNodes, nodeId).slice(0, -1);
    if (parents.length === 0) return [WORKSPACE_SEGMENT];
    return parents.map((folder) => ({ key: folder.id, label: folder.name, to: `/project/${folder.id}` }));
  }, [workspaceNodes, nodeId]);

  const file = useCallback(
    async (selected: File[]) => {
      if (nodeId) await tryStartPdfImports(selected, { workspaceNodeId: nodeId });
    },
    [nodeId]
  );

  if (!node && !loading) {
    return (
      <div className={styles.empty}>
        <FolderX size={48} strokeWidth={1} />
        <p>ワークスペースが見つかりません</p>
      </div>
    );
  }

  const isEmpty = merged.length === 0 && jobs.length === 0 && childFolders.length === 0;

  return (
    <div
      className={`${styles.container} ${paneDropTarget ? styles.paneDropTarget : ""}`}
      data-project-drop-id={nodeId}
      data-workspace-id={nodeId}
      data-workspace-drop-inside=""
      data-pane-drop=""
    >
      <PdfFileInput inputRef={fileInputRef} onFiles={(selected) => void file(selected)} />
      <header className={styles.header} data-tauri-drag-region>
        <div className={styles.headerText}>
          <TitleWithPath segments={parentSegments}>
            <h1 className={styles.title} title={node?.name}>{node?.name ?? "…"}</h1>
          </TitleWithPath>
          {node?.description && <p className={styles.description}>{node.description}</p>}
        </div>
        <div className={styles.headerActions}>
          <LibrarySortMenu />
          <LibraryViewToggle />
          <button
            type="button"
            className={styles.exportButton}
            disabled={!node || subtreeCount === 0}
            onClick={() => {
              if (node) folderExport.openExport(node);
            }}
            aria-label="このフォルダを書き出す"
          >
            <Upload size={18} />
            <span className={styles.exportLabel}>書き出す</span>
          </button>
          <AddPaperButton className={styles.addButton} onPickFile={() => fileInputRef.current?.click()} workspaceNodeId={nodeId} />
        </div>
      </header>
      {loading ? (
        <div className={styles.loadingWrap}>
          <Loader2 size={28} className={styles.spin} />
          <p>読み込み中...</p>
        </div>
      ) : isEmpty ? (
        <div className={styles.emptyState}>
          <FileText size={48} strokeWidth={1} />
          <p>{searchQuery.trim() ? "一致する項目がありません" : "まだフォルダも論文もありません"}</p>
          <p className={styles.hint}>
            このフォルダ内の子フォルダと、このフォルダおよび子フォルダの論文を表示します。
          </p>
        </div>
      ) : (
        <div className={styles.list}>
          {childFolders.length > 0 && (
            <div className={view === "grid" ? styles.tileGrid : styles.folderList}>
              {childFolders.map((folder) => {
                const paperIds = subtreePaperIds(folder.id, workspaceNodes, memberships);
                return (
                  <WorkspaceFolderCard
                    key={folder.id}
                    node={folder}
                    layout={view}
                    coverPaperIds={paperIds}
                    childFolderCount={listChildWorkspaceNodes(workspaceNodes, folder.id).length}
                    paperCount={paperIds.length}
                    dropTarget={dropTargetId === folder.id || (folderDrag.drop?.id === folder.id && !folderDrag.drop.error)}
                    onDragStart={(event) => folderDrag.onPointerDown(event, folder.id)}
                    onClickCapture={folderDrag.onClickCapture}
                    onOpen={() => {
                      if (draggingPaperId) return;
                      if (inPane) useSplitView.getState().openSplit(folderTab(folder.id));
                      else navigate(`/project/${folder.id}`);
                    }}
                  />
                );
              })}
            </div>
          )}
          <LibraryPaperList
            view={view}
            papers={merged}
            busyId={null}
            jobs={jobs}
            recovery={recovery}
            sourceNodeId={nodeId}
            onOpen={(paper) => openPaper(paper, `?workspace=${nodeId}`)}
            onDeleteRequest={requestDelete}
            renderActions={(paper) => (
              <PaperMenu
                paper={paper}
                variant="workspace"
                onRemoveFromWorkspace={(paperId) => {
                  if (nodeId) {
                    void removePaperFromWorkspace(nodeId, paperId).then(() => removeMembershipLocal(nodeId, paperId));
                  }
                }}
                onDeleteRequest={requestDelete}
              />
            )}
          />
        </div>
      )}
      <ExportDialog
        open={folderExport.showExport}
        busy={folderExport.exportBusy}
        status={folderExport.exportStatus}
        error={folderExport.exportError}
        title="フォルダを書き出す"
        scopeNote={
          folderExport.target
            ? `「${folderExport.target.name}」とその子フォルダの論文 ${subtreePaperIds(folderExport.target.id, workspaceNodes, memberships).length} 件を、フォルダ階層つき ZIP にまとめます。失敗した論文はスキップし report に残します。`
            : null
        }
        allowEpubSync={false}
        onClose={folderExport.closeExport}
        onExport={(values) => {
          void folderExport.handleExport(values);
        }}
      />
    </div>
  );
}
