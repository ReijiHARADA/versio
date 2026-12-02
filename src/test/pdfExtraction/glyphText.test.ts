import { describe, expect, it } from "vitest";
import { normalizeGlyphText } from "../../services/pdfService";

describe("normalizeGlyphText", () => {
  it("maps Kangxi radicals used as kanji to the ideographs", () => {
    expect(normalizeGlyphText("⼈⽂情報学")).toBe("人文情報学");
    expect(normalizeGlyphText("⼀部該当")).toBe("一部該当");
  });
  it("leaves other text alone", () => {
    expect(normalizeGlyphText("自然言語処理 and ﬁ ligatures")).toBe("自然言語処理 and ﬁ ligatures");
  });
});
