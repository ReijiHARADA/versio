import { fileNameForTitle, freeNoteRef, titleFromRef } from "./localProvider";
import { bytesToBase64, pathToSrc, srcToPath } from "./noteImages";
import type { NoteContent, NoteProvider, NoteSummary } from "./types";

/** A folder of Markdown the user registered in Settings (an Obsidian vault or any notes folder). */
export type NoteVault = { id: string; name: string; location: string; available: boolean };

export const vaultProviderId = (vaultId: string) => `vault-${vaultId}`;

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

type WriteOutcome = { kind: "ok"; revision: string } | { kind: "conflict"; current: NoteContent | null };

/**
 * Notes read and written in place in the vault through Rust commands. The frontend only names the
 * vault and a path inside it; Rust keeps the path inside the folder and checks the base revision.
 */
export function createVaultNoteProvider(vault: NoteVault, invoke: Invoke): NoteProvider {
  const id = vaultProviderId(vault.id);
  const args = (path: string) => ({ vaultId: vault.id, path });
  const summary = (path: string, modifiedMs?: number): NoteSummary => ({
    id: `${id}:${path}`,
    title: titleFromRef(path),
    updatedAt: modifiedMs ? new Date(modifiedMs).toISOString() : undefined,
  });
  const exists = (path: string) => invoke<boolean>("note_vault_exists", args(path));

  return {
    id,
    label: vault.name,
    capabilities: { rename: true, images: true, tables: true },
    async list() {
      const notes = await invoke<{ path: string; modifiedMs: number }[]>("note_vault_list_notes", { vaultId: vault.id });
      return notes.map((note) => summary(note.path, note.modifiedMs)).sort((a, b) => a.title.localeCompare(b.title, "ja", { numeric: true }));
    },
    read: (path) => invoke<NoteContent | null>("note_vault_read", args(path)),
    async write(path, markdown, baseRevision) {
      const result = await invoke<WriteOutcome>("note_vault_write", { ...args(path), markdown, baseRevision });
      return result.kind === "ok" ? { ok: true, revision: result.revision } : { ok: false, conflict: result.current };
    },
    async create(title) {
      const path = await freeNoteRef(exists, "", title);
      const result = await invoke<WriteOutcome>("note_vault_write", { ...args(path), markdown: "", baseRevision: null });
      if (result.kind !== "ok") throw new Error("ノートの作成に失敗しました");
      return summary(path);
    },
    async saveImage(path, fileName, bytes) {
      const src = await invoke<string>("note_vault_save_image", {
        vaultId: vault.id,
        notePath: path,
        fileName,
        data: bytesToBase64(bytes),
      });
      return pathToSrc(src);
    },
    async readImage(path, src) {
      const data = await invoke<ArrayBuffer>("note_vault_read_image", { vaultId: vault.id, notePath: path, src: srcToPath(src) });
      return new Uint8Array(data);
    },
    remove: (path) => invoke<string>("note_vault_trash", args(path)),
    async restore(trashed, path) {
      const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "";
      const target = (await exists(path)) ? await freeNoteRef(exists, dir, titleFromRef(path)) : path;
      await invoke("note_vault_untrash", { vaultId: vault.id, trashed, path: target });
      return summary(target);
    },
    purge: (trashed) => invoke("note_vault_purge_trashed", { trashed }),
    async rename(path, title) {
      const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "";
      if (dir + fileNameForTitle(title) === path) return summary(path);
      const next = await freeNoteRef(exists, dir, title);
      await invoke("note_vault_rename", { vaultId: vault.id, from: path, to: next });
      return summary(next);
    },
  };
}
