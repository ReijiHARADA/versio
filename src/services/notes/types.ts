/**
 * Note Provider Interface. A note lives in the user's own store (app-local Markdown today,
 * an Obsidian vault or Notion later); Versio keeps no second copy. The UI only sees these types.
 */

/** `<providerId>:<ref>`. `ref` is the provider's own reference (a relative path, a Notion page id). */
export type NoteId = string;

export type NoteSummary = {
  id: NoteId;
  title: string;
  /** ISO timestamp, when the provider knows it. */
  updatedAt?: string;
};

export type NoteContent = {
  markdown: string;
  /** Opaque version token. A write only lands when the caller's base revision is still current. */
  revision: string;
};

export type NoteWriteResult = { ok: true; revision: string } | { ok: false; conflict: NoteContent | null };

export type NoteCapabilities = {
  rename: boolean;
  images: boolean;
  tables: boolean;
};

export interface NoteProvider {
  readonly id: string;
  readonly label: string;
  readonly capabilities: NoteCapabilities;
  list(): Promise<NoteSummary[]>;
  /** Null when the note no longer exists. */
  read(ref: string): Promise<NoteContent | null>;
  /** `baseRevision` null means "create only if absent". */
  write(ref: string, markdown: string, baseRevision: string | null): Promise<NoteWriteResult>;
  create(title: string): Promise<NoteSummary>;
  /** Present when `capabilities.rename`. Returns the note under its new id. */
  rename?(ref: string, title: string): Promise<NoteSummary>;
  /** Moves the note to its store's trash (recoverable there). */
  remove?(ref: string): Promise<void>;
}
