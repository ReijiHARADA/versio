/**
 * Tests of the measuring stick itself: the gold scored as output is clean, and every
 * known error type injected into it is caught by the right check — and only that one.
 */
import { describe, expect, it } from "vitest";
import { goldAsOutput, scoreDoc, type ErrorKind } from "./score";
import { bootstrapDiff, bootstrapMean } from "./stats";
import type { GoldDoc, GoldElement, OutputBlock, OutputPaper } from "./types";

const box = (page: number, y: number, h = 60): GoldElement["boxes"] => [{ page, bbox: [50, y, 300, y + h] }];
let n = 0;
const el = (kind: GoldElement["kind"], text: string, extra: Partial<GoldElement> = {}): GoldElement => ({ id: `e${++n}`, kind, text, boxes: box(1, n * 10), source: "draft", ...extra });

const P1 = "Reading scientific papers in a second language costs researchers considerable time, and machine translation of extracted text helps only when the extraction keeps every sentence intact.";
const P2 = "Earlier tools convert each page into plain text, but they often mix running heads, captions and footnotes into the body, which breaks sentences and confuses the translation model.";
const P3 = "We therefore measure extraction against reviewed ground truth that records the reading order, the position of each element on the page, and the exact printed text of every paragraph.";
const P4 = "The method combines a layout detection model with rules that reconcile the detected regions with the text layer of the PDF, keeping paragraphs whole across columns and pages.";

function makeGold(): GoldDoc {
  n = 0;
  const fig = el("figure", "", { boxes: [{ page: 2, bbox: [60, 100, 540, 400] }] });
  const tab = el("table", "", { boxes: [{ page: 3, bbox: [60, 100, 540, 300] }], cells: [["Model", "Accuracy"], ["Rules", "94.2"], ["Layout model", "97.8"]] });
  return {
    version: 2,
    id: "synthetic",
    stratum: { field: "info-hci", kind: "conference", script: "en" },
    split: "dev",
    license: "CC-BY-4.0",
    sourceUrl: "https://example.org/paper",
    pdfSha256: "0",
    pages: 3,
    meta: {
      title: "Measuring Extraction the Way Readers Read",
      authors: [{ name: "Hanako Yamada", affiliations: [0] }, { name: "John Smith", affiliations: [1] }],
      affiliations: ["The University of Tokyo, Japan", "University of Example, USA"],
      venue: null,
      doi: null,
      lang: "en",
    },
    elements: [
      el("chrome", "Proceedings of the Synthetic Conference on Reading 2026"),
      el("heading", "Abstract"),
      el("abstract", "We present a reviewed benchmark of academic documents across fields and a scorer that counts only the differences a reader would notice."),
      el("heading", "1 Introduction"),
      el("paragraph", P1),
      el("paragraph", P2),
      fig,
      el("caption", "Figure 1: Overview of the measurement pipeline used in this study.", { captionOf: fig.id }),
      el("heading", "2 Method"),
      el("paragraph", P3),
      el("paragraph", P4),
      el("footnote", "1 The code and the scorer are released under the MIT license."),
      tab,
      el("caption", "Table 1: Paragraph accuracy of the two extraction routes.", { captionOf: tab.id }),
      el("heading", "References"),
      el("reference", "[1] A. Author. A study of document layout analysis. Journal of Documents, 2020."),
      el("reference", "[2] B. Writer. Reading order recovery for scientific articles. In Proc. Reading, 2021."),
    ],
    review: [],
  };
}

const kinds = (blocks: OutputBlock[], paper: OutputPaper, gold = makeGold()) => {
  const s = scoreDoc(gold, blocks, paper);
  return { s, kinds: new Set(s.errors.filter((e) => e.severity !== "minor").map((e) => e.kind)), fatal: s.errors.some((e) => e.severity === "fatal") };
};
const base = () => goldAsOutput(makeGold());
const textIndex = (blocks: OutputBlock[], text: string) => blocks.findIndex((b) => b.text === text);
const only = (got: Set<ErrorKind>, ...want: ErrorKind[]) => expect([...got].sort()).toEqual([...want].sort());

describe("self-consistency", () => {
  it("the gold scored as output is clean with no errors at all", () => {
    const { blocks, paper } = base();
    const s = scoreDoc(makeGold(), blocks, paper);
    expect(s.errors).toEqual([]);
    expect(s.clean).toBe(true);
    expect(s.metrics.body).toEqual({ gold: 5, found: 5, exact: 5 });
    expect(s.metrics.figures).toEqual({ gold: 1, measured: 1, ok: 1 });
  });
});

describe("injected errors are caught by the right check", () => {
  it("a dropped paragraph is fatal 'missing'", () => {
    const { blocks, paper } = base();
    blocks.splice(textIndex(blocks, P2), 1);
    const r = kinds(blocks, paper);
    only(r.kinds, "missing");
    expect(r.fatal).toBe(true);
  });

  it("two paragraphs swapped is fatal 'order'", () => {
    const { blocks, paper } = base();
    const i = textIndex(blocks, P3);
    const j = textIndex(blocks, P4);
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
    const r = kinds(blocks, paper);
    only(r.kinds, "order");
  });

  it("two paragraphs glued into one block is 'merged'", () => {
    const { blocks, paper } = base();
    const i = textIndex(blocks, P1);
    blocks[i] = { ...blocks[i], text: `${P1} ${P2}` };
    blocks.splice(textIndex(blocks, P2), 1);
    only(kinds(blocks, paper).kinds, "merged");
  });

  it("a paragraph cut in two blocks is 'split'", () => {
    const { blocks, paper } = base();
    const i = textIndex(blocks, P3);
    const cut = P3.indexOf(" the reading order");
    blocks.splice(i, 1, { id: "a", type: "paragraph", text: P3.slice(0, cut) }, { id: "b", type: "paragraph", text: P3.slice(cut) });
    only(kinds(blocks, paper).kinds, "split");
  });

  it("one missing word is major 'garbled', half a paragraph is fatal", () => {
    const one = base();
    one.blocks[textIndex(one.blocks, P1)].text = P1.replace(" considerable", "");
    const r1 = kinds(one.blocks, one.paper);
    only(r1.kinds, "garbled");
    expect(r1.fatal).toBe(false);
    const half = base();
    half.blocks[textIndex(half.blocks, P1)].text = P1.slice(0, 90);
    expect(kinds(half.blocks, half.paper).fatal).toBe(true);
  });

  it("a page header inside a paragraph is caught", () => {
    const { blocks, paper } = base();
    const i = textIndex(blocks, P2);
    blocks[i].text = P2.replace("captions and", "captions Proceedings of the Synthetic Conference on Reading 2026 and");
    const r = kinds(blocks, paper);
    expect(r.kinds.has("intrusion") || r.kinds.has("chrome-in-body")).toBe(true);
  });

  it("a heading output as a paragraph is 'heading-missed'", () => {
    const { blocks, paper } = base();
    blocks[textIndex(blocks, "2 Method")].type = "paragraph";
    only(kinds(blocks, paper).kinds, "heading-missed");
  });

  it("a paragraph output as a heading is caught", () => {
    const { blocks, paper } = base();
    blocks[textIndex(blocks, P4)].type = "heading";
    const r = kinds(blocks, paper);
    expect(r.kinds.has("wrong-type")).toBe(true);
    expect(r.kinds.has("false-heading")).toBe(true);
  });

  it("a caption in the body is 'caption-in-body'", () => {
    const { blocks, paper } = base();
    const fig = blocks.find((b) => b.type === "figure")!;
    blocks.splice(blocks.indexOf(fig) + 1, 0, { id: "cap", type: "paragraph", text: fig.text });
    fig.text = "";
    only(kinds(blocks, paper).kinds, "caption-in-body");
  });

  it("a sub-figure caption in the body is 'caption-in-body'; inside the figure it is fine", () => {
    const gold = makeGold();
    const fig = gold.elements.find((e) => e.kind === "figure")!;
    gold.elements.splice(gold.elements.indexOf(fig) + 1, 0, { id: "sub", kind: "subcaption", text: "(a) Design stage collaboration", boxes: fig.boxes, captionOf: fig.id, source: "draft" });
    const ok = goldAsOutput(gold);
    expect(scoreDoc(gold, ok.blocks, ok.paper).errors).toEqual([]);
    const bad = goldAsOutput(gold);
    const i = bad.blocks.findIndex((b) => b.type === "figure");
    bad.blocks.splice(i + 1, 0, { id: "x", type: "paragraph", text: "(a) Design stage collaboration" });
    only(kinds(bad.blocks, bad.paper, gold).kinds, "caption-in-body");
  });

  it("a shrunken figure crop is 'figure-crop'", () => {
    const { blocks, paper } = base();
    const fig = blocks.find((b) => b.type === "figure")!;
    fig.crop = { page: 2, bbox: [60, 250, 540, 400] };
    only(kinds(blocks, paper).kinds, "figure-crop");
  });

  it("a crop with a margin around the figure is fine; one twice as big is not", () => {
    const margin = base();
    margin.blocks.find((b) => b.type === "figure")!.crop = { page: 2, bbox: [45, 90, 550, 410] };
    only(kinds(margin.blocks, margin.paper).kinds);
    const huge = base();
    huge.blocks.find((b) => b.type === "figure")!.crop = { page: 2, bbox: [40, 60, 560, 760] };
    only(kinds(huge.blocks, huge.paper).kinds, "figure-crop");
  });

  it("lost table cells are 'table-cells'", () => {
    const { blocks, paper } = base();
    const tab = blocks.find((b) => b.type === "table")!;
    tab.cells = tab.cells!.slice(0, 3);
    only(kinds(blocks, paper).kinds, "table-cells");
  });

  it("front matter: title word, author and affiliations", () => {
    const { blocks, paper } = base();
    only(kinds(blocks, { ...paper, title: "Measuring Extraction the Way Writers Read" }).kinds, "title");
    only(kinds(blocks, { ...paper, authors: ["Hanako Yamada"] }).kinds, "author-missing");
    only(kinds(blocks, { ...paper, affiliations: [] }).kinds, "affiliation-missing");
    only(kinds(blocks, { ...paper, authors: ["Yamada, H.", "J. Smith"] }).kinds);
  });

  it("contact e-mails: unmeasured while the extractor has no e-mail field, an error once it has", () => {
    const gold = makeGold();
    gold.meta.emails = ["hanako@example.ac.jp"];
    const { blocks, paper } = goldAsOutput(gold);
    const s = scoreDoc(gold, blocks, paper);
    expect(s.errors).toEqual([]);
    expect(s.metrics.emailsUnmeasured).toBe(true);
    only(kinds(blocks, { ...paper, emails: [] }, gold).kinds, "email-missing");
    only(kinds(blocks, { ...paper, emails: ["Hanako@example.ac.jp"] }, gold).kinds);
  });

  it("an untranslated paragraph without a warning is major; a warning on a correct one is minor", () => {
    const silent = base();
    silent.blocks[textIndex(silent.blocks, P1)].translatable = false;
    only(kinds(silent.blocks, silent.paper).kinds, "untranslated-silent");
    const warned = base();
    warned.blocks[textIndex(warned.blocks, P1)].warning = "split-interrupted";
    const r = kinds(warned.blocks, warned.paper);
    only(r.kinds);
    expect(r.s.metrics.warnings.onCorrect).toBe(1);
  });
});

describe("differences a reader would not notice keep the document clean", () => {
  it("case, quotes, dashes, line-end hyphen, list markers", () => {
    const { blocks, paper } = base();
    blocks[textIndex(blocks, "Abstract")].text = "ABSTRACT";
    blocks[textIndex(blocks, "2 Method")].text = "2. METHOD";
    blocks[textIndex(blocks, P2)].text = P2.replace("running heads", "“running” heads").replace("footnotes", "foot-\nnotes");
    const s = scoreDoc(makeGold(), blocks, paper);
    expect(s.errors).toEqual([]);
  });

  it("a space inside a word is minor only", () => {
    const { blocks, paper } = base();
    blocks[textIndex(blocks, P1)].text = P1.replace("translation", "transla tion");
    const s = scoreDoc(makeGold(), blocks, paper);
    expect(s.clean).toBe(true);
    expect(s.metrics.minorHunks).toBe(1);
  });
});

describe("Japanese text", () => {
  it("one dropped character is an error; line-break spaces are not", () => {
    const gold = makeGold();
    const jp = "本研究では、日本語の学術論文を対象として、抽出した本文の読む順番と段落のまとまりを評価する。";
    gold.meta.lang = "ja";
    gold.elements.push({ id: "jp", kind: "paragraph", text: jp, boxes: box(3, 500), source: "draft" });
    const ok = goldAsOutput(gold);
    ok.blocks[ok.blocks.length - 1].text = jp.replace("日本語の", "日本語の\n ");
    expect(scoreDoc(gold, ok.blocks, ok.paper).errors).toEqual([]);
    const bad = goldAsOutput(gold);
    bad.blocks[bad.blocks.length - 1].text = jp.replace("段落の", "段の");
    expect(scoreDoc(gold, bad.blocks, bad.paper).errors.map((e) => e.kind)).toEqual(["garbled"]);
  });
});

describe("bootstrap", () => {
  it("a consistent improvement is real, a coin flip is not", () => {
    const a = Array.from({ length: 20 }, (_, i) => (i < 14 ? 1 : 0));
    const b = Array.from({ length: 20 }, (_, i) => (i < 19 ? 1 : 0));
    expect(bootstrapDiff(a, b).real).toBe(true);
    const c = Array.from({ length: 20 }, (_, i) => (i === 0 ? 0 : i === 15 ? 1 : a[i]));
    expect(bootstrapDiff(a, c).real).toBe(false);
    expect(bootstrapMean(a).mean).toBeCloseTo(0.7);
  });
});
