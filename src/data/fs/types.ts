export type FileSystem = {
  readBytes(path: string): Promise<Uint8Array | null>;
  writeBytes(path: string, data: Uint8Array): Promise<void>;
  readText(path: string): Promise<string | null>;
  writeText(path: string, text: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  remove(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
  /**
   * Revision and DOI of every Paper Package in one call (desktop app). Without
   * it, startup sync reads each `paper.json` on its own. `revision` is -1 when
   * `paper.json` cannot be parsed.
   */
  listPaperPackages?(): Promise<PaperPackageSummary[]>;
};

export type PaperPackageSummary = { id: string; revision: number; doi: string | null };
