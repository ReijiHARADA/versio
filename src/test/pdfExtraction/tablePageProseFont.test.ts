import { describe, expect, it } from "vitest";
import { reconstructDocument } from "../../services/pdfLayout";
import type { ExtractedTextItem } from "../../services/pdfService";

const item = (text: string, page: number, y: number, fontSize: number, x = 72, width = 460): ExtractedTextItem => ({
  text, x, y, width, height: fontSize, fontSize, fontName: "Body", page,
});
const vocabulary = "participants completed protocol results compared groups again motor learning tasks sessions trained baseline retention transfer electrodes cortex alpha beta gamma power coherence fatigue posture balance reaching tapping sequence".split(" ");
const sentence = (seed: number, words: number) => {
  const text = Array.from({ length: words }, (_, i) => vocabulary[(seed * 7 + i * (seed % 5 + 1)) % vocabulary.length]).join(" ");
  return `${text[0].toUpperCase()}${text.slice(1)}.`;
};

describe("table pages in a table-heavy review", () => {
  it("measures the prose size on pages without a table caption", () => {
    const pages = [];
    for (let page = 1; page <= 2; page += 1) {
      const items = Array.from({ length: 50 }, (_, i) => item(sentence(page * 100 + i, 14), page, 72 + i * 13, 9));
      pages.push({ pageNumber: page, width: 612, height: 792, textItems: items });
    }
    for (let page = 3; page <= 8; page += 1) {
      const items = [item(`TABLE 2 (Continued)`, page, 50, 7, 72, 90)];
      for (let i = 0; i < 70; i += 1) items.push(item(sentence(page * 100 + i + 50, 13), page, 70 + i * 10, 7));
      pages.push({ pageNumber: page, width: 612, height: 792, textItems: items });
    }
    const blocks = reconstructDocument(pages).blocks;
    const onTablePages = blocks.filter((block) => block.pageStart >= 3 && block.role !== "table_caption");
    expect(onTablePages.length).toBeGreaterThan(0);
    expect(onTablePages.every((block) => block.role !== "paragraph")).toBe(true);
  });

  it("takes the small-type pages that run up to a caption set only at the table's end", () => {
    const pages = [];
    for (let page = 1; page <= 3; page += 1) {
      const items = Array.from({ length: 50 }, (_, i) => item(sentence(page * 100 + i, 14), page, 72 + i * 13, 9));
      pages.push({ pageNumber: page, width: 612, height: 792, textItems: items });
    }
    for (let page = 4; page <= 7; page += 1) {
      const items = [];
      for (let i = 0; i < 70; i += 1) {
        items.push(item(sentence(page * 100 + i + 50, 4), page, 70 + i * 10, 5, 72, 120));
        items.push(item(sentence(page * 100 + i + 60, 4), page, 70 + i * 10, 5, 230, 120));
        items.push(item(sentence(page * 100 + i + 70, 4), page, 70 + i * 10, 5, 390, 120));
      }
      if (page === 7) items.push(item("TABLE 2: Characteristics of the included studies", page, 780, 9, 72, 260));
      pages.push({ pageNumber: page, width: 612, height: 792, textItems: items });
    }
    const blocks = reconstructDocument(pages).blocks;
    const rows = blocks.filter((block) => block.pageStart >= 4 && block.role !== "table_caption");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((block) => block.role === "paragraph")).toEqual([]);
    expect(blocks.some((block) => block.pageStart <= 3 && block.role === "paragraph")).toBe(true);
  });

  it("leaves an appendix set in small type next to a table caption to the paragraphs", () => {
    const pages = [];
    for (let page = 1; page <= 3; page += 1) {
      const items = Array.from({ length: 50 }, (_, i) => item(sentence(page * 100 + i, 14), page, 72 + i * 13, 9));
      pages.push({ pageNumber: page, width: 612, height: 792, textItems: items });
    }
    const appendix = [];
    for (let i = 0; i < 70; i += 1) appendix.push(item(sentence(400 + i, 16), 4, 70 + i * 10, 6.5));
    pages.push({ pageNumber: 4, width: 612, height: 792, textItems: appendix });
    pages.push({ pageNumber: 5, width: 612, height: 792, textItems: [item("TABLE 3: Packages used in the implementation", 5, 80, 9, 72, 260),
      ...Array.from({ length: 20 }, (_, i) => item(sentence(500 + i, 14), 5, 300 + i * 13, 9))] });
    const blocks = reconstructDocument(pages).blocks;
    expect(blocks.some((block) => block.pageStart === 4 && block.role === "paragraph")).toBe(true);
  });
});
