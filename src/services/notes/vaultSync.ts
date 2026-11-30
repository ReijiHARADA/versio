import { isTauriApp } from "../../utils/serverReady";
import { emitNotesChanged, setExternalNoteProviders } from "./noteService";
import { createVaultNoteProvider, vaultProviderId, type NoteVault } from "./vaultProvider";

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke: tauriInvoke } = await import("@tauri-apps/api/core");
  return tauriInvoke<T>(cmd, args);
}

export async function listNoteVaults(): Promise<NoteVault[]> {
  return isTauriApp() ? invoke<NoteVault[]>("note_vault_list") : [];
}

/** Opens the Finder folder picker and registers the folder. Null when cancelled. */
export function addNoteVault(): Promise<NoteVault | null> {
  return invoke<NoteVault | null>("note_vault_add");
}

/** Forgets a vault. Its folder and notes stay as they are. */
export function removeNoteVault(vaultId: string): Promise<void> {
  return invoke("note_vault_remove", { vaultId });
}

/** Registers the connected external stores: every available vault, then Notion (desktop app only). */
export async function connectNoteVaults(): Promise<void> {
  const vaults = await listNoteVaults().catch(() => []);
  const { notionProviders } = await import("./notion/notionSync");
  setExternalNoteProviders([
    ...vaults.filter((vault) => vault.available).map((vault) => createVaultNoteProvider(vault, invoke)),
    ...(await notionProviders().catch(() => [])),
  ]);
}

let listening: Promise<void> | null = null;

/**
 * Forwards the Rust watcher's `note-vault-changed` events as note change events, and calls
 * `onAnyChange` (debounced) so lists pick up added, moved or deleted files.
 */
export function listenNoteVaultChanges(onAnyChange: () => void): Promise<void> {
  if (!isTauriApp()) return Promise.resolve();
  listening ??= (async () => {
    const { listen } = await import("@tauri-apps/api/event");
    let timer: ReturnType<typeof setTimeout> | null = null;
    await listen<{ vaultId: string; paths: string[] }>("note-vault-changed", ({ payload }) => {
      const provider = vaultProviderId(payload.vaultId);
      emitNotesChanged(payload.paths.filter((path) => path.endsWith(".md")).map((path) => `${provider}:${path}`));
      if (timer) clearTimeout(timer);
      timer = setTimeout(onAnyChange, 400);
    });
  })();
  return listening;
}
