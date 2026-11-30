import { describe, expect, it } from "vitest";
import { NoteMarkdown } from "../markdown/noteMarkdown";
import {
  blockToChunk,
  chunkToBlock,
  chunksToMarkdown,
  markdownToChunks,
  planPageUpdate,
  richTextToMarkdown,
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
