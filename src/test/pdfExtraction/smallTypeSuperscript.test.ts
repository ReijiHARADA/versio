import { describe, expect, it } from "vitest";
import { reconstructDocument } from "../../services/pdfLayout";
import type { ExtractedTextItem } from "../../services/pdfService";

const item = (text: string, x: number, y: number, width: number, fontSize: number): ExtractedTextItem =>
  ({ text, x, y, width, height: fontSize, fontSize, fontName: "f", page: 1, rotation: 0 }) as ExtractedTextItem;

describe("superscripts in small-type regions", () => {
  it("keeps a raised digit set smaller than the letter it follows, among small table type", () => {
    // A table set at 7 pt makes 7 pt the median size; the 10 pt prose line beside it carries `λ` + raised `2`.
    const table = Array.from({ length: 40 }, (_, k) => item(`${k}.0`, 320 + (k % 4) * 50, 100 + Math.floor(k / 4) * 10, 20, 7));
    const prose = [item("Bilinguals skipped (λ", 51, 441.3, 87.8, 10), item("2", 138.9, 437.3, 3.5, 7), item("(1) = 25.42, p < .001) and regressed", 142.5, 441.3, 150, 10)];
    const doc = reconstructDocument([{ pageNumber: 1, width: 595, height: 842, textItems: [...table, ...prose] }]);
    const text = doc.blocks.map((b) => b.text).join(" ");
    expect(text).toContain("(λ2(1) = 25.42");
  });
});
