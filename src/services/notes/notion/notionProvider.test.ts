import { describe, expect, it } from "vitest";
import { NoteMarkdown } from "../markdown/noteMarkdown";
import { createNotionNoteProvider, type NotionApi } from "./notionProvider";

type Block = { id: string; type: string; has_children: boolean; [k: string]: unknown };
const rt = (text: string) => [{ type: "text", plain_text: text, text: { content: text, link: null }, annotations: {} }];

/** In-memory Notion with one page, enough of the API for the provider. */
function fakeNotion(blocks: Block[]) {
  let seq = 0;
  const calls: string[] = [];
  const page = { id: "page", object: "page", last_edited_time: "2026-11-30T00:00:00.000Z", properties: { Name: { type: "title", title: [{ plain_text: "研究メモ" }] } } };
  const api: NotionApi = async (method, path, body) => {
    calls.push(`${method} ${path.split("?")[0]}`);
    const ok = (value: unknown) => ({ status: 200, body: JSON.stringify(value) });
    const b = body as Record<string, unknown> | undefined;
    if (method === "GET" && path === "/v1/pages/page") return ok(page);
    if (method === "GET" && path.startsWith("/v1/blocks/page/children")) return ok({ results: blocks, has_more: false, next_cursor: null });
    if (method === "PATCH" && path === "/v1/blocks/page/children") {
      const created = (b!.children as Block[]).map((c) => ({ ...c, id: `new${++seq}`, has_children: false }));
      const at = b!.after ? blocks.findIndex((x) => x.id === b!.after) + 1 : blocks.length;
      blocks.splice(at, 0, ...created);
      return ok({ results: blocks });
    }
    const blockId = /^\/v1\/blocks\/([^/]+)$/.exec(path)?.[1];
    if (blockId && method === "DELETE") {
      blocks.splice(blocks.findIndex((x) => x.id === blockId), 1);
      return ok({});
    }
    if (blockId && method === "PATCH") {
      const target = blocks.find((x) => x.id === blockId)!;
      Object.assign(target, b);
      return ok(target);
    }
    if (method === "PATCH" && path === "/v1/pages/page") {
      page.properties.Name.title = [{ plain_text: ((b!.properties as any).Name.title[0].text.content) }];
      return ok(page);
    }
    return { status: 404, body: "{}" };
  };
  return { api, blocks, calls };
}

const start = (): Block[] => [
  { id: "h", type: "heading_1", has_children: false, heading_1: { rich_text: rt("目的") } },
  { id: "p", type: "paragraph", has_children: false, paragraph: { rich_text: [{ ...rt("色付き")[0], annotations: { color: "red" } }] } },
  { id: "tog", type: "toggle", has_children: true, toggle: { rich_text: rt("詳細") } },
  { id: "q", type: "paragraph", has_children: false, paragraph: { rich_text: rt("最後") } },
];

describe("Notion note provider", () => {
  it("saves an edit by touching only the changed blocks and keeps the toggle", async () => {
    const notion = fakeNotion(start());
    const provider = createNotionNoteProvider(notion.api, { parentPageId: () => null });
    const loaded = (await provider.read("page"))!;
    const md = new NoteMarkdown();
    const doc = md.parse(loaded.markdown);
    // edit the last paragraph and add one after the heading, as the editor would
    const last = doc.content!.at(-1)!;
    last.content = [{ type: "text", text: "最後（改）" }];
    doc.content!.splice(1, 0, { type: "paragraph", content: [{ type: "text", text: "追加" }] });
    notion.calls.length = 0;
    const result = await provider.write("page", md.serialize(doc), loaded.revision);
    expect(result.ok).toBe(true);
    expect(notion.blocks.map((b) => b.id)).toEqual(["h", "new1", "p", "tog", "q"]);
    expect((notion.blocks[4].paragraph as any).rich_text[0].text.content).toBe("最後（改）");
    expect((notion.blocks[2].paragraph as any).rich_text[0].annotations.color).toBe("red");
    expect(notion.calls.filter((c) => !c.startsWith("GET"))).toEqual(["PATCH /v1/blocks/page/children", "PATCH /v1/blocks/q"]);
  });

  it("refuses to save over a change made in Notion since loading", async () => {
    const notion = fakeNotion(start());
    const provider = createNotionNoteProvider(notion.api, { parentPageId: () => null });
    const loaded = (await provider.read("page"))!;
    (notion.blocks[3].paragraph as any).rich_text = rt("Notion で編集");
    const result = await provider.write("page", loaded.markdown + "\n追記\n", loaded.revision);
    expect(result).toMatchObject({ ok: false, conflict: { markdown: expect.stringContaining("Notion で編集") } });
    expect(notion.blocks).toHaveLength(4);
  });

  it("renames through the page's title property", async () => {
    const notion = fakeNotion(start());
    const provider = createNotionNoteProvider(notion.api, { parentPageId: () => null });
    expect(await provider.rename!("page", "新しい題")).toMatchObject({ id: "notion:page", title: "新しい題" });
    await expect(provider.create("x")).rejects.toThrow("作成先ページ");
  });
});
