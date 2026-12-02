import type { WorkspaceNode } from "../../types/project";

/** What the title bar search covers on the current route. */
export function searchScopeLabel(pathname: string, nodes: WorkspaceNode[]): string {
  if (pathname.startsWith("/reader/")) return "この論文";
  if (pathname === "/inbox") return "インボックス";
  if (pathname === "/favorites") return "お気に入り";
  const project = pathname.match(/^\/project\/([^/]+)/);
  if (project) return nodes.find((n) => n.id === decodeURIComponent(project[1]))?.name ?? "ワークスペース";
  return "ライブラリ";
}
