import { useEffect, useState } from "react";
import { isTauriApp } from "../../utils/serverReady";
import { addNoteVault, listNoteVaults, removeNoteVault } from "../../services/notes/vaultSync";
import type { NoteVault } from "../../services/notes/vaultProvider";
import { useNoteStore } from "../../stores/noteStore";
import { showToast } from "../../stores/toastStore";
import { SettingsCard, SettingsRow } from "./SettingsPrimitives";
import { SettingsSelect } from "./SettingsSelect";
import {
  connectNotion,
  disconnectNotion,
  getNotionParentPage,
  notionStatus,
  setNotionParentPage,
  type NotionStatus,
} from "../../services/notes/notion/notionSync";
import { NOTION_PROVIDER_ID } from "../../services/notes/notion/notionProvider";
import styles from "./SettingsScreen.module.css";

/**
 * Where notes live. Notes stay in the user's own folders (an Obsidian vault or any folder of
 * Markdown); Versio reads and writes the files in place and keeps no copy.
 */
export function NoteStorageCard() {
  const [vaults, setVaults] = useState<NoteVault[] | null>(null);
  const [busy, setBusy] = useState(false);
  const desktop = isTauriApp();

  const [notion, setNotion] = useState<NotionStatus | null>(null);
  const [token, setToken] = useState("");
  const [parentPage, setParentPage] = useState<string | null>(null);
  const notes = useNoteStore((state) => state.notes);
  const notionPages = notes.filter((note) => note.id.startsWith(`${NOTION_PROVIDER_ID}:`));

  useEffect(() => {
    void listNoteVaults().then(setVaults, () => setVaults([]));
    void notionStatus().then(setNotion);
    void getNotionParentPage().then(setParentPage, () => undefined);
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
        description="Obsidian の Vault や Markdown のフォルダを選ぶと、そのフォルダのノートを Versio で直接開いて編集できます（コピーは作りません）。新しいノートは最初のフォルダに作ります（フォルダが無く Notion に接続していれば Notion、どちらも無ければ Versio 内）。解除してもフォルダとノートはそのまま残ります。"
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
      <SettingsRow
        label="Notion"
        description={
          notion?.connected
            ? `接続中${notion.name ? `（${notion.name}）` : ""}。Notion でページの「…」→「接続」からこの連携を追加したページだけが表示されます。Versio が編集しない種類のブロック（トグル・コールアウト・表・データベースなど）はそのまま残し、変更したブロックだけを書き換えます。`
            : "notion.so/my-integrations で内部インテグレーション（Internal Integration）を作り、そのトークンを貼り付けて接続します。トークンは macOS のキーチェーンに保存し、Notion 以外には送りません。"
        }
        align="start"
      >
        <div className={styles.actionRow}>
          {!desktop ? (
            <span className={styles.statusText}>デスクトップ版のみ</span>
          ) : notion?.connected ? (
            <button
              type="button"
              className={styles.ghostButton}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await disconnectNotion();
                  setNotion({ connected: false, name: null });
                })
              }
            >
              接続を解除
            </button>
          ) : (
            <>
              <span className={styles.inputField}>
                <input
                  className={styles.input}
                  type="password"
                  autoComplete="off"
                  aria-label="Notion のトークン"
                  placeholder="ntn_…"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                />
              </span>
              <button
                type="button"
                className={styles.button}
                disabled={busy || !token.trim()}
                onClick={() =>
                  void run(async () => {
                    setNotion(await connectNotion(token));
                    setToken("");
                  })
                }
              >
                接続
              </button>
            </>
          )}
        </div>
      </SettingsRow>
      {notion?.connected && (
        <SettingsRow label="Notion の作成先" description="Versio で作る Notion ページの親ページ。">
          <SettingsSelect
            aria-label="Notion の作成先"
            value={parentPage ?? ""}
            options={[
              { value: "", label: "選択してください" },
              ...notionPages.map((page) => ({ value: page.id.slice(NOTION_PROVIDER_ID.length + 1), label: page.title })),
            ]}
            onChange={(value) => {
              setParentPage(value || null);
              void setNotionParentPage(value || null);
            }}
          />
        </SettingsRow>
      )}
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
