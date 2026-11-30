import { describe, expect, it } from "vitest";
import { NoteMarkdown } from "./noteMarkdown";

const OBSIDIAN = `---
tags: [paper, ai]
aliases: ["メモ"]
---
# 見出し

本文 **太字** と *斜体* と [[Wiki Link|別名]] と ![[embed.png]] と #tag と脚注[^1]。

- 項目
    - 4 スペースの入れ子
* アスタリスクの箇条書き

> [!note] Callout
> 中身

| A | B |
|---|:-:|
| 1 | 2 |

<div class="x">html</div>

$$
E = mc^2
$$

- [ ] タスク
- [x] 済み

\`\`\`ts
const a = 1;
\`\`\`

[^1]: 脚注
`;

describe("NoteMarkdown", () => {
  const md = new NoteMarkdown();

  it("writes an untouched note back byte for byte", () => {
    expect(md.serialize(md.parse(OBSIDIAN))).toBe(OBSIDIAN);
  });

  it("re-renders only the edited block and keeps wiki links and footnote refs in it", () => {
    const doc = md.parse(OBSIDIAN);
    const paragraph = doc.content!.find((node) => node.type === "paragraph")!;
    paragraph.content!.push({ type: "text", text: " 追記" });
    const out = md.serialize(doc);
    expect(out).toContain("[[Wiki Link|別名]] と ![[embed.png]] と #tag と脚注[^1]。 追記");
    expect(out.replace(" 追記", "")).toBe(OBSIDIAN);
  });

  it("keeps unsupported blocks as raw source", () => {
    const types = md.parse(OBSIDIAN).content!.filter((n) => n.type === "rawBlock").map((n) => n.attrs!.text.split("\n")[0]);
    expect(types).toEqual(["---", '<div class="x">html</div>', "$$", "[^1]: 脚注"]);
  });

  it("renders new content as Markdown", () => {
    const out = md.serialize({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "新規" }] },
        { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph", content: [{ type: "text", text: "完了" }] }] }] },
      ],
    });
    expect(out).toBe("## 新規\n\n- [x] 完了\n");
  });

  it("treats an empty note as one empty paragraph and writes nothing back", () => {
    const doc = md.parse("");
    expect(doc.content).toEqual([{ type: "paragraph" }]);
    expect(md.serialize(doc)).toBe("");
  });

  it("reads Obsidian callouts as editable callouts and writes them back", () => {
    const doc = md.parse("> [!warning] 締切\n> 本文\n> 二行目\n");
    expect(doc.content![0]).toMatchObject({ type: "callout", attrs: { type: "warning", title: "締切" } });
    doc.content![0].content![0].content!.push({ type: "text", text: "追記" });
    expect(md.serialize(doc)).toBe("> [!warning] 締切\n> 本文\n> 二行目追記\n");
    expect(
      md.serialize({ type: "doc", content: [{ type: "callout", attrs: { type: "tip", title: "" }, content: [{ type: "paragraph", content: [{ type: "text", text: "ヒント" }] }] }] })
    ).toBe("> [!tip]\n> ヒント\n");
  });
});
