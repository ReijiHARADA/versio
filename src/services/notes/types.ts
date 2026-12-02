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
  /** The note this one sits under (a Notion child page), when the provider has one. */
  parentId?: NoteId;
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
  /**
   * Present when `capabilities.images`. Stores image bytes for the note and returns the `src` to
   * write in its Markdown (relative to the note, or a store-specific reference).
   */
  saveImage?(ref: string, fileName: string, bytes: Uint8Array): Promise<string>;
  /** Bytes behind an image `src` in the note, for stores whose images the webview cannot load directly. */
  readImage?(ref: string, src: string): Promise<Uint8Array | null>;
  /** Moves the note to its store's trash and returns where it went (the `trashRef` for `restore` / `purge`). */
  remove?(ref: string): Promise<string>;
  /** Moves a trashed note back to `ref`, or to a free name beside it when `ref` is taken. */
  restore?(trashRef: string, ref: string): Promise<NoteSummary>;
  /** Deletes a trashed note for good. Absent for stores that empty their own trash (Notion). */
  purge?(trashRef: string): Promise<void>;
}

/** Link to another note (`versio://note/<noteId>`), used for Notion child pages shown inside their parent. */
export const NOTE_LINK_SCHEME = "versio://note/";
