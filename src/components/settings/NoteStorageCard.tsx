import { useEffect, useState } from "react";
import { isTauriApp } from "../../utils/serverReady";
import { addNoteVault, listNoteVaults, removeNoteVault } from "../../services/notes/vaultSync";
import type { NoteVault } from "../../services/notes/vaultProvider";
import { useNoteStore } from "../../stores/noteStore";
import { showToast } from "../../stores/toastStore";
import { SettingsCard, SettingsRow } from "./SettingsPrimitives";
import styles from "./SettingsScreen.module.css";

/**
 * Where notes live. Notes stay in the user's own folders (an Obsidian vault or any folder of
 * Markdown); Versio reads and writes the files in place and keeps no copy.
 */
export function NoteStorageCard() {
  const [vaults, setVaults] = useState<NoteVault[] | null>(null);
  const [busy, setBusy] = useState(false);
  const desktop = isTauriApp();

  useEffect(() => {
    void listNoteVaults().then(setVaults, () => setVaults([]));
  }, []);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      setVaults(await listNoteVaults());
      await useNoteStore.getState().refresh();
    } catch (error) {
      showToast({ kind: "error", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsCard title="ノートの保存先">
      <SettingsRow
        label="ノートのフォルダ"
        description="Obsidian の Vault や Markdown のフォルダを選ぶと、そのフォルダのノートを Versio で直接開いて編集できます（コピーは作りません）。新しいノートは最初のフォルダに作ります。フォルダが無いときは Versio 内に保存します。解除してもフォルダとノートはそのまま残ります。"
        align="start"
      >
        <div className={styles.actionRow}>
          {!desktop ? (
            <span className={styles.statusText}>デスクトップ版のみ</span>
          ) : (
            <button type="button" className={styles.button} disabled={busy} onClick={() => void run(addNoteVault)}>
              フォルダを追加
            </button>
          )}
        </div>
      </SettingsRow>
      {vaults?.map((vault) => (
        <SettingsRow key={vault.id} label={vault.name} description={vault.available ? vault.location : `見つかりません: ${vault.location}`}>
          <button type="button" className={styles.ghostButton} disabled={busy} onClick={() => void run(() => removeNoteVault(vault.id))}>
            解除
          </button>
        </SettingsRow>
      ))}
    </SettingsCard>
  );
}
