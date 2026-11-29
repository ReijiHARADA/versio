import { startBackgroundImport } from "./import/startBackgroundImport";

export function isPdfFilename(name: string): boolean {
  return name.toLowerCase().split("?")[0].endsWith(".pdf");
}

export function isPdfFile(file: File): boolean {
  return file.type.includes("pdf") || isPdfFilename(file.name);
}

export function pdfPaths(paths: string[]): string[] {
  return paths.filter((path) => isPdfFilename(path));
}

export function importWorkspaceNodeIdFromLocation(
  pathname: string,
  search: string
): string | undefined {
  const match = pathname.match(/^\/project\/([^/]+)/);
  if (match?.[1]) return match[1];
  const fromQuery = new URLSearchParams(search).get("workspace") ?? new URLSearchParams(search).get("project");
  return fromQuery || undefined;
}

export async function fileFromDroppedPath(path: string): Promise<File> {
  const { invoke } = await import("@tauri-apps/api/core");
  const bytes = await invoke<ArrayBuffer>("read_dropped_pdf", { path });
  const name = path.split("/").pop() || "paper.pdf";
  const data = new Uint8Array(bytes);
  const file = new File([data], name, {
    type: "application/pdf",
  });
  Object.defineProperty(file, "path", { value: path });
  return file;
}

/** Starts one background import per PDF, in order, so several dropped or picked files all land. */
export async function tryStartPdfImports(
  files: File[],
  options?: { workspaceNodeId?: string }
): Promise<void> {
  for (const file of files) await startBackgroundImport(file, options);
}

export async function tryStartPdfImport(
  file: File,
  options?: { workspaceNodeId?: string }
): Promise<boolean> {
  return startBackgroundImport(file, options);
}
