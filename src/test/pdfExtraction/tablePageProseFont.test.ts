import { describe, expect, it } from "vitest";
import { reconstructDocument } from "../../services/pdfLayout";
import type { ExtractedTextItem } from "../../services/pdfService";

const item = (text: string, page: number, y: number, fontSize: number, x = 72, width = 460): ExtractedTextItem => ({
  text, x, y, width, height: fontSize, fontSize, fontName: "Body", page,
});
const vocabulary = "participants completed protocol results compared groups again motor learning tasks sessions trained baseline retention transfer electrodes cortex alpha beta gamma power coherence fatigue posture balance reaching tapping sequence".split(" ");
const sentence = (seed: number, words: number) =>
  Array.from({ length: words }, (_, i) => vocabulary[(seed * 7 + i * (seed % 5 + 1)) % vocabulary.length]).join(" ");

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
      for (let i = 0; i < 70; i += 1) items.push(item(sentence(page * 100 + i + 50, 12), page, 70 + i * 10, 5));
      if (page === 7) items.push(item("TABLE 2: Characteristics of the included studies", page, 780, 9, 72, 260));
      pages.push({ pageNumber: page, width: 612, height: 792, textItems: items });
    }
    const blocks = reconstructDocument(pages).blocks;
    const rows = blocks.filter((block) => block.pageStart >= 4 && block.role !== "table_caption");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((block) => block.role === "paragraph")).toEqual([]);
    expect(blocks.some((block) => block.pageStart <= 3 && block.role === "paragraph")).toBe(true);
  });
});
