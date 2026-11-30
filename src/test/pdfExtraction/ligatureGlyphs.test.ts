import { describe, expect, it } from "vitest";
import { repairLigatureGlyphs } from "../../services/pdfLayout";
import type { ExtractedPage, ExtractedTextItem } from "../../services/pdfService";

const item = (text: string, y: number): ExtractedTextItem => ({ text, x: 72, y, width: 400, height: 10, fontSize: 10, fontName: "Body", page: 1 });
const page = (...texts: string[]): ExtractedPage => ({ pageNumber: 1, width: 612, height: 792, textItems: texts.map((t, i) => item(t, 100 + i * 12)) });

describe("repairLigatureGlyphs", () => {
  it("puts back the ligature that makes a word the paper prints elsewhere", () => {
    const [out] = repairLigatureGlyphs([page("targets at three dierent distances", "two different setups", "the rst trial", "the first block")]);
    expect(out.textItems.map((t) => t.text)).toEqual(["targets at three different distances", "two different setups", "the first trial", "the first block"]);
  });
  it("reads a y-diaeresis inside a word as ffi", () => {
    const [out] = repairLigatureGlyphs([page("the CCA coeÿcients were suÿcient")]);
    expect(out.textItems[0].text).toBe("the CCA coefficients were sufficient");
  });
  it("leaves a private-use symbol it cannot place", () => {
    const [out] = repairLigatureGlyphs([page("a value x of the model")]);
    expect(out.textItems[0].text).toBe("a value x of the model");
  });
});
