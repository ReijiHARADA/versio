import { noteRevision } from "../localProvider";
import type { NoteProvider, NoteSummary } from "../types";
import { blockToChunk, chunksToMarkdown, markdownToChunks, NOTION_UPLOAD_SCHEME, planPageUpdate, stableNotionMarkdown, type Chunk, type NotionBlock, type PageOp } from "./notionMarkdown";

export const NOTION_PROVIDER_ID = "notion";

/** Sends one Notion API request (through Rust, which holds the token). */
export type NotionApi = (method: string, path: string, body?: unknown) => Promise<{ status: number; body: string }>;

type NotionPage = {
  id: string;
  object: "page";
  archived?: boolean;
  in_trash?: boolean;
  last_edited_time?: string;
  parent?: { type: string; page_id?: string };
  properties?: Record<string, { type: string; title?: { plain_text: string }[] }>;
};

export class NotionError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function call<T>(api: NotionApi, method: string, path: string, body?: unknown): Promise<T> {
  const res = await api(method, path, body);
  if (res.status >= 200 && res.status < 300) return JSON.parse(res.body || "{}") as T;
  let message = `Notion がエラーを返しました (${res.status})`;
  try {
    const parsed = JSON.parse(res.body) as { message?: string };
    if (res.status === 404) message = "Notion のページが見つかりません（連携が共有されていない可能性があります）";
    else if (res.status === 401) message = "Notion の連携が無効になりました。設定から接続し直してください";
    else if (res.status === 409) message = "Notion 側で同時に編集されました。少し待って保存し直してください";
    else if (parsed.message) message = `Notion: ${parsed.message}`;
  } catch {
    // keep the generic message
  }
  throw new NotionError(message, res.status);
}

function pageTitle(page: NotionPage): string {
  for (const prop of Object.values(page.properties ?? {})) {
    if (prop.type === "title") return (prop.title ?? []).map((t) => t.plain_text).join("") || "無題";
  }
  return "無題";
}

function titlePropertyName(page: NotionPage): string {
  return Object.entries(page.properties ?? {}).find(([, prop]) => prop.type === "title")?.[0] ?? "title";
}

async function topLevelBlocks(api: NotionApi, pageId: string): Promise<NotionBlock[]> {
  const blocks: NotionBlock[] = [];
  let cursor: string | null = null;
  do {
    const query: string = `page_size=100${cursor ? `&start_cursor=${encodeURIComponent(cursor)}` : ""}`;
    const res: { results: NotionBlock[]; has_more: boolean; next_cursor: string | null } = await call(api, "GET", `/v1/blocks/${pageId}/children?${query}`);
    blocks.push(...res.results);
    cursor = res.has_more ? res.next_cursor : null;
  } while (cursor);
  return blocks;
}

async function readChunks(api: NotionApi, pageId: string): Promise<{ chunks: Chunk[]; markdown: string; revision: string } | null> {
  try {
    const page = await call<NotionPage>(api, "GET", `/v1/pages/${pageId}`);
    if (page.archived || page.in_trash) return null;
  } catch (error) {
    if (error instanceof NotionError && error.status === 404) return null;
    throw error;
  }
  const chunks = (await topLevelBlocks(api, pageId)).map(blockToChunk);
  const markdown = chunksToMarkdown(chunks);
  return { chunks, markdown, revision: await noteRevision(stableNotionMarkdown(markdown)) };
}

/** Applies the planned edits in order; inserts are placed after the block named by the plan. */
async function applyOps(api: NotionApi, pageId: string, old: Chunk[], ops: PageOp[]): Promise<void> {
  const remaining = new Set(old.map((c) => c.id));
  const known = new Set(old.map((c) => c.id));
  let lastInserted: string | null = null;
  for (const op of ops) {
    if (op.op === "delete") {
      await call(api, "DELETE", `/v1/blocks/${op.id}`);
      remaining.delete(op.id);
    } else if (op.op === "update") {
      const { type, ...data } = op.block;
      await call(api, "PATCH", `/v1/blocks/${op.id}`, { [type]: data[type] });
    } else {
      const after = op.after === "previous" ? lastInserted : op.after === "start" ? null : op.after;
      if (after == null && op.after === "start" && remaining.size > 0) {
        // The 2022-06-28 API can append after a block or at the end, not before the first block.
        throw new Error("Notion ページの先頭には追加できません。2 行目以降に書いてください");
      }
      for (let i = 0; i < op.blocks.length; i += 100) {
        const anchor: string | null = i === 0 ? after : lastInserted;
        await call(api, "PATCH", `/v1/blocks/${pageId}/children`, {
          children: op.blocks.slice(i, i + 100),
          ...(anchor ? { after: anchor } : {}),
        });
        // The response does not reliably list only the new blocks: find them in the page instead.
        const fresh = (await topLevelBlocks(api, pageId)).map((block) => block.id).filter((id) => !known.has(id));
        for (const id of fresh) known.add(id);
        lastInserted = fresh[fresh.length - 1] ?? lastInserted;
      }
    }
  }
}

/**
 * Notion pages the integration can see (the user shares pages with it in Notion). Saving rewrites
 * only the blocks whose Markdown changed and keeps blocks Versio cannot edit; before writing it
 * re-reads the page and stops if someone changed it since it was loaded.
 */
export function createNotionNoteProvider(
  api: NotionApi,
  options: {
    parentPageId: () => string | null;
    /** Sends an image with the File Upload API; returns the upload id. */
    uploadImage?: (fileName: string, bytes: Uint8Array) => Promise<string>;
  }
): NoteProvider {
  const summary = (page: NotionPage): NoteSummary => ({
    id: `${NOTION_PROVIDER_ID}:${page.id}`,
    title: pageTitle(page),
    updatedAt: page.last_edited_time,
    ...(page.parent?.type === "page_id" && page.parent.page_id ? { parentId: `${NOTION_PROVIDER_ID}:${page.parent.page_id}` } : {}),
  });
  return {
    id: NOTION_PROVIDER_ID,
    label: "Notion",
    capabilities: { rename: true, images: Boolean(options.uploadImage), tables: false },
    async list() {
      const pages: NotionPage[] = [];
      let cursor: string | null = null;
      for (let round = 0; round < 10; round++) {
        const res: { results: NotionPage[]; has_more: boolean; next_cursor: string | null } = await call(api, "POST", "/v1/search", {
          filter: { property: "object", value: "page" },
          sort: { direction: "descending", timestamp: "last_edited_time" },
          page_size: 100,
          ...(cursor ? { start_cursor: cursor } : {}),
        });
        pages.push(...res.results.filter((page) => page.object === "page" && !page.archived && !page.in_trash));
        if (!res.has_more) break;
        cursor = res.next_cursor;
      }
      return pages.map(summary);
    },
    async read(ref) {
      const page = await readChunks(api, ref);
      return page ? { markdown: page.markdown, revision: page.revision } : null;
    },
    async write(ref, markdown, baseRevision) {
      const current = await readChunks(api, ref);
      if (!current) return { ok: false, conflict: null };
      if (current.revision !== baseRevision) return { ok: false, conflict: { markdown: current.markdown, revision: current.revision } };
      await applyOps(api, ref, current.chunks, planPageUpdate(current.chunks, markdownToChunks(markdown)));
      const after = await readChunks(api, ref);
      return after ? { ok: true, revision: after.revision } : { ok: false, conflict: null };
    },
    async create(title) {
      const parent = options.parentPageId();
      if (!parent) throw new Error("設定で Notion の作成先ページを選んでください");
      const page = await call<NotionPage>(api, "POST", "/v1/pages", {
        parent: { page_id: parent },
        properties: { title: { title: [{ type: "text", text: { content: title } }] } },
      });
      return summary(page);
    },
    // An upload is attached when the next save writes its image block (Notion drops it after an hour unattached).
    saveImage: options.uploadImage
      ? async (_ref, fileName, bytes) => NOTION_UPLOAD_SCHEME + (await options.uploadImage!(fileName, bytes))
      : undefined,
    async remove(ref) {
      // Notion keeps archived pages in its trash for 30 days, then deletes them itself (no purge here).
      await call(api, "PATCH", `/v1/pages/${ref}`, { archived: true });
      return ref;
    },
    async restore(trashRef) {
      return summary(await call<NotionPage>(api, "PATCH", `/v1/pages/${trashRef}`, { archived: false }));
    },
    async rename(ref, title) {
      const page = await call<NotionPage>(api, "GET", `/v1/pages/${ref}`);
      const updated = await call<NotionPage>(api, "PATCH", `/v1/pages/${ref}`, {
        properties: { [titlePropertyName(page)]: { title: [{ type: "text", text: { content: title } }] } },
      });
      return summary(updated);
    },
  };
}
