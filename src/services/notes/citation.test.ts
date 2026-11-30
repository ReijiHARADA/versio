import { describe, expect, it } from "vitest";
import { citationBlocks, citationContent, citationLink, citedPaperIds, inTextCitation, parseCitationLink, type NoteCitation } from "./citation";
import { NoteMarkdown } from "./markdown/noteMarkdown";

const base: NoteCitation = {
  paperId: "p-1",
  blockId: "b/7",
  kind: "text",
  text: "注意機構は\n長い依存を扱える。",
  original: "Attention handles long dependencies.",
  page: 4,
  title: "Attention",
  authors: ["Vaswani, Ashish", "Noam Shazeer", "Niki Parmar"],
  year: 2017,
  doi: "10.5555/3295222",
};

describe("note citations", () => {
  it("formats in-text citations", () => {
    expect(inTextCitation(base)).toBe("Vaswani et al. (2017)");
    expect(inTextCitation({ ...base, authors: ["Ada Lovelace", "Alan Turing"] })).toBe("Lovelace & Turing (2017)");
    expect(inTextCitation({ ...base, authors: ["山田 太郎"], year: null })).toBe("山田太郎");
    expect(inTextCitation({ ...base, authors: [] })).toBe("Attention (2017)");
  });

  it("round-trips versio links and finds cited papers in Markdown", () => {
    const href = citationLink("p 1", "b/7");
    expect(parseCitationLink(href)).toEqual({ paperId: "p 1", blockId: "b/7" });
    expect(parseCitationLink("https://example.com")).toBeNull();
    expect([...citedPaperIds(`[a](${href}) [b](versio://paper/p-2) versio://paper/p-2#x`)]).toEqual(["p 1", "p-2"]);
  });

  it("writes a quote that reads on its own outside Versio", () => {
    const md = new NoteMarkdown().serialize({ type: "doc", content: [citationContent(base)] });
    expect(md).toBe(
      "> “注意機構は 長い依存を扱える。”\n>\n> *原文: Attention handles long dependencies.*\n>\n" +
        "> — Vaswani et al. (2017), p. 4, [doi:10.5555/3295222](https://doi.org/10.5555/3295222) [Versio で開く](versio://paper/p-1#b%2F7)\n"
    );
  });

  it("leaves out the original when the user took the original text", () => {
    const md = new NoteMarkdown().serialize({ type: "doc", content: [citationContent({ ...base, text: base.original!, doi: null, page: null })] });
    expect(md).not.toContain("原文");
    expect(md).toContain("> — Vaswani et al. (2017) [Versio で開く]");
  });
});

describe("figure citations", () => {
  const figure: NoteCitation = { ...base, kind: "figure", text: "図 1: 構造", original: null, image: "assets/fig1.png" };

  it("put the saved image above the quote, as a Markdown image Obsidian reads", () => {
    const md = new NoteMarkdown().serialize({ type: "doc", content: citationBlocks(figure, { imageSrc: "attachments/Vaswani%20et%20al.%20(2017)%20図1.png" }) });
    expect(md.split("\n")[0]).toBe("![図 1: 構造](attachments/Vaswani%20et%20al.%20(2017)%20図1.png)");
    expect(md).toContain("> 図 1: 構造");
    expect(new NoteMarkdown().parse(md).content?.[0]).toMatchObject({ type: "image", attrs: { src: "attachments/Vaswani%20et%20al.%20(2017)%20図1.png" } });
  });

  it("write a table without an image as a Markdown table when the store has tables", () => {
    const table: NoteCitation = { ...figure, image: null, tableRows: [["Model", "BLEU"], ["Base", "27.3"], ["Big"]] };
    const md = new NoteMarkdown().serialize({ type: "doc", content: citationBlocks(table, { tables: true }) });
    expect(md).toMatch(/^\| Model\s*\| BLEU\s*\|\n\|[-| ]+\|\n\| Base\s*\| 27\.3\s*\|\n\| Big\s*\|\s*\|/);
    expect(citationBlocks(table, { tables: false }).map((b) => b.type)).toEqual(["blockquote"]);
  });
});

describe("versio links in saved notes", () => {
  it("keep their href through a load and an edit", () => {
    const md = new NoteMarkdown();
    const source = "> “a”\n>\n> — X (2020) [Versio で開く](versio://paper/p-1#b1)\n\n段落\n";
    const doc = md.parse(source);
    doc.content!.at(-1)!.content!.push({ type: "text", text: "追記" });
    expect(md.serialize(doc)).toContain("(versio://paper/p-1#b1)");
  });
});

describe("correspondingOriginal", () => {
  it("picks the sentences the selection covers when the sentence counts match", async () => {
    const { correspondingOriginal } = await import("./citation");
    const ja = "最初の文です。二番目の文です。三番目の文です。";
    const en = "This is the first. This is the second. This is the third.";
    expect(correspondingOriginal(ja, en, "二番目")).toBe("This is the second.");
    expect(correspondingOriginal(ja, en, "文です。二番目")).toBe("This is the first. This is the second.");
    expect(correspondingOriginal("一文だけ。", "One. Two.", "一文")).toBe("One. Two.");
  });
});
