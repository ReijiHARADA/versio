import { getSetting, saveSetting } from "../../database";
import { isTauriApp } from "../../../utils/serverReady";
import { createNotionNoteProvider, type NotionApi } from "./notionProvider";
import type { NoteProvider } from "../types";
import { bytesToBase64 } from "../noteImages";

export type NotionStatus = { connected: boolean; name: string | null };

const PARENT_SETTING = "notionParentPageId";

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke: tauriInvoke } = await import("@tauri-apps/api/core");
  return tauriInvoke<T>(cmd, args);
}

const api: NotionApi = (method, path, body) =>
  invoke("notion_request", { method, path, body: body === undefined ? null : JSON.stringify(body) });

let status: Promise<NotionStatus> | null = null;
let parentPageId: string | null = null;

/** Connection state, asked once per launch (and again after connecting / disconnecting). */
export function notionStatus(): Promise<NotionStatus> {
  if (!isTauriApp()) return Promise.resolve({ connected: false, name: null });
  status ??= invoke<NotionStatus>("notion_status").catch(() => ({ connected: false, name: null }));
  return status;
}

/** Checks the Internal Integration token with Notion and keeps it in the Keychain (Rust side). */
export async function connectNotion(token: string): Promise<NotionStatus> {
  const result = await invoke<NotionStatus>("notion_connect", { token });
  status = Promise.resolve(result);
  return result;
}

export async function disconnectNotion(): Promise<void> {
  await invoke("notion_disconnect");
  status = Promise.resolve({ connected: false, name: null });
}

export async function getNotionParentPage(): Promise<string | null> {
  parentPageId = (await getSetting<string>(PARENT_SETTING).catch(() => undefined)) ?? null;
  return parentPageId;
}

export async function setNotionParentPage(pageId: string | null): Promise<void> {
  parentPageId = pageId;
  await saveSetting(PARENT_SETTING, pageId);
}

/** The Notion store when connected (desktop app only). */
export async function notionProviders(): Promise<NoteProvider[]> {
  if (!(await notionStatus()).connected) return [];
  await getNotionParentPage();
  return [
    createNotionNoteProvider(api, {
      parentPageId: () => parentPageId,
      uploadImage: (fileName, bytes) => invoke<string>("notion_upload_image", { fileName, data: bytesToBase64(bytes) }),
    }),
  ];
}
