import { describe, expect, it } from "vitest";
import { NoteMarkdown } from "../markdown/noteMarkdown";
import {
  blockToChunk,
  chunkToBlock,
  chunksToMarkdown,
  markdownToChunks,
  planPageUpdate,
  richTextToMarkdown,
  stableNotionMarkdown,
  type NotionBlock,
  type RichText,
} from "./notionMarkdown";

const rt = (text: string, a: RichText["annotations"] = {}, url?: string): RichText => ({
  type: "text",
  plain_text: text,
  text: { content: text, link: url ? { url } : null },
  annotations: a,
});
const block = (id: string, type: string, data: object, has_children = false): NotionBlock => ({ id, type, has_children, [type]: data });

const PAGE: NotionBlock[] = [
  block("h", "heading_2", { rich_text: [rt("背景")] }),
  block("p", "paragraph", { rich_text: [rt("太字", { bold: true }), rt(" と "), rt("リンク", {}, "https://example.com"), rt(" a*b")] }),
  block("b1", "bulleted_list_item", { rich_text: [rt("一つ目")] }),
  block("b2", "bulleted_list_item", { rich_text: [rt("二つ目")] }),
  block("t", "toggle", { rich_text: [rt("開閉")] }, true),
  block("c", "callout", { rich_text: [rt("注意")], icon: { emoji: "💡" }, color: "red_background" }),
  block("todo", "to_do", { rich_text: [rt("やる")], checked: true }),
];

describe("Notion page as Markdown", () => {
  const chunks = PAGE.map(blockToChunk);
  const md = chunksToMarkdown(chunks);

  it("renders supported blocks and keeps the rest as placeholders", () => {
    expect(md).toBe(
      "## 背景\n\n**太字** と [リンク](https://example.com) a\\*b\n\n- 一つ目\n- 二つ目\n\n" +
        "<!-- notion:t toggle\n開閉\n-->\n\n> [!note]\n> 注意\n\n- [x] やる\n"
    );
    expect(richTextToMarkdown([rt("改行\nあり")])).toBe("改行  \nあり");
  });

  it("plans nothing for an unchanged page, even after the editor round trip", () => {
    const editor = new NoteMarkdown();
    const roundTrip = editor.serialize(editor.parse(md));
    expect(roundTrip).toBe(md);
    expect(planPageUpdate(chunks, markdownToChunks(roundTrip))).toEqual([]);
  });

  it("updates an edited block in place and inserts new ones after their neighbour", () => {
    const edited = md.replace("- 二つ目", "- 二つ目（改）\n- 三つ目").replace("## 背景\n\n", "## 背景\n\n新しい段落\n\n");
    const ops = planPageUpdate(chunks, markdownToChunks(edited));
    expect(ops).toEqual([
      { op: "insert", after: "h", blocks: [{ type: "paragraph", paragraph: { rich_text: [expect.objectContaining({ text: { content: "新しい段落", link: null } })] } }] },
      { op: "update", id: "b2", block: expect.objectContaining({ type: "bulleted_list_item" }) },
      { op: "insert", after: "b2", blocks: [expect.objectContaining({ type: "bulleted_list_item" })] },
    ]);
  });

  it("deletes removed blocks, including a placeholder the user removed, and never touches kept placeholders", () => {
    const edited = md.replace("> [!note]\n> 注意\n\n", "").replace("**太字** と [リンク](https://example.com) a\\*b\n\n", "");
    const ops = planPageUpdate(chunks, markdownToChunks(edited));
    expect(ops).toEqual([
      { op: "delete", id: "p" },
      { op: "delete", id: "c" },
    ]);
  });

  it("never deletes a read-only block whose placeholder left the editor", () => {
    const withChild = [...chunks, blockToChunk(block("cp", "child_page", { title: "2026-12-01" }))];
    const text = chunksToMarkdown(withChild);
    const toggle = "<!-- notion:t toggle\n開閉\n-->\n\n";
    const child = text.slice(text.indexOf("<!-- notion:cp"));
    const edited = text.replace(toggle, "").replace(child, "[online test]\n");
    const ops = planPageUpdate(withChild, markdownToChunks(edited));
    expect(ops.some((op) => op.op === "delete")).toBe(false);
    expect(ops).toEqual([{ op: "insert", after: "cp", blocks: [expect.objectContaining({ type: "paragraph" })] }]);
  });

  it("turns inline Markdown into Notion rich text", () => {
    expect(chunkToBlock("**a** *b* `c` [d](https://x.y) ~~e~~")).toMatchObject({
      type: "paragraph",
      paragraph: {
        rich_text: [
          { text: { content: "a" }, annotations: { bold: true } },
          { text: { content: " " } },
          { text: { content: "b" }, annotations: { italic: true } },
          { text: { content: " " } },
          { text: { content: "c" }, annotations: { code: true } },
          { text: { content: " " } },
          { text: { content: "d", link: { url: "https://x.y" } } },
          { text: { content: " " } },
          { text: { content: "e" }, annotations: { strikethrough: true } },
        ],
      },
    });
    expect(chunkToBlock("- [ ] 未完")).toMatchObject({ type: "to_do", to_do: { checked: false, rich_text: [{ text: { content: "未完" } }] } });
    expect(chunkToBlock("### 見出し")).toMatchObject({ type: "heading_3" });
    expect(chunkToBlock("> [!tip]\n> 気をつける")).toMatchObject({ type: "callout", callout: { rich_text: [{ text: { content: "気をつける" } }] } });
  });
});

describe("Notion images", () => {
  it("attaches an image uploaded from Versio as a file_upload block", () => {
    expect(chunkToBlock("![図 1](notion-upload:1a2b3c4d-0000-4000-8000-000000000000)")).toMatchObject({
      type: "image", image: { type: "file_upload", file_upload: { id: "1a2b3c4d-0000-4000-8000-000000000000" } },
    });
  });

  it("shows uploaded images through their current URL without changing the revision", () => {
    const block = (url: string) =>
      ({ id: "img-1", type: "image", has_children: false, image: { type: "file", file: { url } } }) as unknown as NotionBlock;
    const a = blockToChunk(block("https://s3.example/x.png?sig=1"));
    const b = blockToChunk(block("https://s3.example/x.png?sig=2"));
    expect(a.editable).toBe(false);
    expect(a.md).toContain("https://s3.example/x.png?sig=1");
    expect(stableNotionMarkdown(a.md)).toBe(stableNotionMarkdown(b.md));
  });
});
