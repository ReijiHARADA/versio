import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useSplitView } from "./splitViewStore";

/**
 * Open tabs above the main card (UI state only, like a browser's tab strip).
 * A tab is a paper (`paper:<id>`, route `/reader/:paperId`) or a workspace folder
 * (`folder:<id>`, route `/project/:projectId`) or a note (`note:<noteId>`, route `/note/:noteId`). The route stays the authority for which
 * tab is active; any other route shows the strip with no tab selected.
 */
export type TabKey = `paper:${string}` | `folder:${string}` | `note:${string}`;
export type TabKind = "paper" | "folder" | "note";

const ROUTE_OF: Record<TabKind, string> = { paper: "reader", folder: "project", note: "note" };
const KIND_OF: Record<string, TabKind> = { reader: "paper", project: "folder", note: "note" };
const TAB_ROUTE_RE = /^\/(reader|project|note)\/([^/?#]+)/;

type PaperTabsState = {
  tabs: TabKey[];
  /** Adds `key` right after `afterKey` (or at the end). No-op when already open. */
  openTab: (key: TabKey, afterKey?: TabKey | null) => void;
  /** Removes the tab and returns the tab to show instead (right neighbour, else left), or null. */
  closeTab: (key: TabKey) => TabKey | null;
  moveTab: (key: TabKey, toIndex: number) => void;
  /** Swaps a tab's key in place (a renamed note). */
  replaceTab: (from: TabKey, to: TabKey) => void;
  /** Keeps only tabs whose paper / folder still exists. */
  retainTabs: (keep: (key: TabKey) => boolean) => void;
};

export const usePaperTabs = create<PaperTabsState>()(
  persist(
    (set, get) => ({
      tabs: [],
      openTab: (key, afterKey) =>
        set((state) => {
          if (state.tabs.includes(key)) return state;
          const at = afterKey ? state.tabs.indexOf(afterKey) : -1;
          const tabs = [...state.tabs];
          tabs.splice(at < 0 ? tabs.length : at + 1, 0, key);
          return { tabs };
        }),
      closeTab: (key) => {
        const { tabs } = get();
        const index = tabs.indexOf(key);
        if (index < 0) return null;
        const next = tabs.filter((id) => id !== key);
        set({ tabs: next });
        return next[index] ?? next[index - 1] ?? null;
      },
      moveTab: (key, toIndex) =>
        set((state) => {
          const from = state.tabs.indexOf(key);
          if (from < 0) return state;
          const tabs = state.tabs.filter((id) => id !== key);
          tabs.splice(Math.max(0, Math.min(toIndex, tabs.length)), 0, key);
          return tabs.every((id, i) => id === state.tabs[i]) ? state : { tabs };
        }),
      replaceTab: (from, to) =>
        set((state) => (state.tabs.includes(from) ? { tabs: state.tabs.map((key) => (key === from ? to : key)) } : state)),
      retainTabs: (keep) =>
        set((state) => {
          const tabs = state.tabs.filter(keep);
          return tabs.length === state.tabs.length ? state : { tabs };
        }),
    }),
    {
      name: "versio-paper-tabs",
      version: 2,
      partialize: (state) => ({ tabs: state.tabs }),
      migrate: migratePaperTabs,
    }
  )
);

/** v1 stored bare paper ids. */
export function migratePaperTabs(persisted: unknown, version: number): { tabs: TabKey[] } {
  const tabs = (persisted as { tabs?: unknown } | null)?.tabs;
  const list = Array.isArray(tabs) ? tabs.filter((id): id is string => typeof id === "string") : [];
  return { tabs: version < 2 ? list.map((id) => paperTab(id)) : (list as TabKey[]) };
}

export const paperTab = (paperId: string): TabKey => `paper:${paperId}`;
export const folderTab = (nodeId: string): TabKey => `folder:${nodeId}`;
export const noteTab = (noteId: string): TabKey => `note:${noteId}`;

export function parseTab(key: TabKey): { kind: TabKind; id: string } {
  const at = key.indexOf(":");
  return { kind: key.slice(0, at) as TabKind, id: key.slice(at + 1) };
}

/** Route of a tab. */
export function tabPath(key: TabKey): string {
  const { kind, id } = parseTab(key);
  return `/${ROUTE_OF[kind]}/${encodeURIComponent(id)}`;
}

/** Tab of a `/reader/:paperId`, `/project/:projectId` or `/note/:noteId` pathname, else null. */
export function tabForPath(pathname: string): TabKey | null {
  const match = TAB_ROUTE_RE.exec(pathname);
  if (!match) return null;
  return `${KIND_OF[match[1]]}:${decodeURIComponent(match[2])}` as TabKey;
}

/** Paper id of a `/reader/:paperId` pathname, else null. */
export function readerPaperId(pathname: string): string | null {
  const match = /^\/reader\/([^/?#]+)/.exec(pathname);
  return match ? decodeURIComponent(match[1]) : null;
}

/** True while the paper has an open tab or sits in the split pane (its body stays in memory for instant switching). */
export function isPaperTabOpen(paperId: string): boolean {
  return usePaperTabs.getState().tabs.includes(paperTab(paperId)) || useSplitView.getState().tab === paperTab(paperId);
}
