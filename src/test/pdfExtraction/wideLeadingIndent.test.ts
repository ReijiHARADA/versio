import { describe, expect, it } from "vitest";
import { reconstructDocument } from "../../services/pdfLayout";
import type { ExtractedTextItem } from "../../services/pdfService";

const item = (text: string, x: number, y: number, width: number): ExtractedTextItem => ({
  text, x, y, width, height: 10, fontSize: 10, fontName: "Body", page: 1,
});
const justified = (y: number) => {
  const words = ["optimizer", "in", "this", "study.", "Its", "Alpha", "operator", "combines", "adaptive", "base-vector"];
  const step = (505 - 90) / words.length;
  return words.map((text, i) => item(text, 90 + i * step, y, step - 8.4));
};

describe("generous leading", () => {
  it("keeps an indented first line with the wrapped lines that go back to the margin", () => {
    const items = [
      item("The previous paragraph ends here with a full stop on a long line.", 90, 360, 300),
      item("Among the candidate metaheuristic optimizers, AE is selected as the main", 110, 394, 395),
    ];
    for (let i = 0; i < 8; i += 1) items.push(...justified(410 + i * 15.6));
    const blocks = reconstructDocument([{ pageNumber: 1, width: 595, height: 842, textItems: items }]).blocks;
    const paragraph = blocks.find((block) => block.text.startsWith("Among the candidate"));
    expect(paragraph?.text).toContain("as the main optimizer in this study.");
  });
});
