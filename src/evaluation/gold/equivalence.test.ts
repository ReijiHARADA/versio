import { describe, expect, it } from "vitest";
import { compareTexts, normalize, sameText, tokenize } from "./equivalence";

describe("rule A: reads the same", () => {
  it.each([
    ["ABSTRACT", "Abstract"],
    ["ﬁnding the ﬂow", "finding the flow"],
    ["“quoted” text", '"quoted" text'],
    ["「引用」した", "“引用”した"],
    ["2008–2010", "2008-2010"],
    ["2008—2010", "2008−2010"],
    ["Smith*†", "Smith"],
    ["as shown [1, 2, 5]", "as shown [1,2,5]"],
    ["• first item", "first item"],
    ["(a) first item", "first item"],
    ["2. Background", "2 Background"],
    ["infor-\nmation retrieval", "information retrieval"],
    ["本研究では 提案 手法を 用いる。", "本研究では提案手法を用いる"],
    ["Ｖｅｒｓｉｏ を使う", "Versioを使う"],
    ["縦書き︒", "縦書き。"],
    ["$x^{2}$ grows", "x² grows"],
    ["the $\\alpha$ value", "the α value"],
    ["\\textbf{bold} word", "bold word"],
    ["soft­hyphen", "softhyphen"],
  ])("%s = %s", (a, b) => expect(sameText(a, b)).toBe(true));

  it("keeps the katakana prolonged sound mark", () => expect(normalize("データ")).toBe("データ"));
});

describe("rule B: minor", () => {
  it.each([
    ["information retrieval", "infor mation retrieval"],
    ["information retrieval", "informa-tion retrieval"],
    ["résumé", "resume"],
    ["a (b) c", "a b c"],
  ])("%s ~ %s", (gold, out) => {
    const c = compareTexts(gold, out);
    expect(c.equal).toBe(true);
    expect(c.minor.length).toBeGreaterThan(0);
  });
});

describe("rule C: error", () => {
  it.each([
    ["the model is not accurate", "the model is accurate"],
    ["we propose a method", "we propose a new method"],
    ["extraction accuracy", "extractoin accuracy"],
    ["本研究では提案手法を用いる", "本研究では手法を用いる"],
    ["values 12 and 13", "values 12 and 18"],
  ])("%s ≠ %s", (gold, out) => expect(compareTexts(gold, out).equal).toBe(false));
});

describe("tokenize", () => {
  it("splits CJK by character and Latin by word", () => {
    expect(tokenize(normalize("Versioで論文 reading"))).toEqual(["versio", "で", "論", "文", "reading"]);
  });
});
