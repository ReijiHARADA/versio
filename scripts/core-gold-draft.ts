/**
 * Draft core gold v2 from the PDF text layer + layout-model regions (<id>/regions.json),
 * independent of Versio's extractor so the gold does not inherit the extractor's
 * mistakes. With a publisher JATS or LaTeX element draft (manifest `ref`), front matter
 * comes from it and draft text that disagrees with it is flagged.
 * The draft is NOT ground truth: the review screen (npm run gold:review) shows flagged
 * elements first. Reviewed gold (review[] non-empty) is never overwritten.
 *
 *   npx vite-node --script scripts/core-gold-draft.ts -- [--ids a,b] [--force]
 */
import fs from "node:fs";
import path from "node:path";
import { jatsElementGold } from "../src/evaluation/elementGold/jats";
import type { ElementGold } from "../src/evaluation/elementGold/types";
import { normalize, tokenize } from "../src/evaluation/gold/equivalence";
import type { Bbox, GoldDoc, GoldElement, GoldKind, GoldStratum } from "../src/evaluation/gold/types";
import { extractPdfPages } from "../src/test/readingOrder/extractPdf";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const arg = (name: string) => (args.indexOf(`--${name}`) >= 0 ? args[args.indexOf(`--${name}`) + 1] : undefined);
const goldDir = path.join(root, "test-data/core-gold");

type ManifestPaper = { id: string; stratum: GoldStratum; split: "dev" | "test"; license: string; sourceUrl: string; pdfSha256: string; lang: string; ref?: "jats" | "latex" };
type Region = { label: string; score: number; box: Bbox };
type Item = { text: string; x0: number; x1: number; top: number; bottom: number; size: number };

const manifest = JSON.parse(fs.readFileSync(path.join(goldDir, "manifest.json"), "utf8")) as { papers: ManifestPaper[] };
const ids = arg("ids")?.split(",") ?? manifest.papers.map((p) => p.id);

const KIND: Record<string, GoldKind> = {
  text: "paragraph",
  section_header: "heading",
  title: "title",
  caption: "caption",
  footnote: "footnote",
  formula: "equation",
  page_header: "chrome",
  page_footer: "chrome",
  list_item: "list-item",
  table: "table",
  picture: "figure",
};
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々、。，．（）「」]/u;
const area = (b: Bbox) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const inter = (a: Bbox, b: Bbox) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const union = (bs: Bbox[]): Bbox => [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))];
const contains = (b: Bbox, x: number, y: number, pad = 2) => x >= b[0] - pad && x <= b[2] + pad && y >= b[1] - pad && y <= b[3] + pad;

/** Lines (top → bottom), items in a line left → right, joined the way a reader reads them. */
/** The page being drafted is set in vertical writing (縦書き): lines are columns read right → left. */
let VERTICAL = false;

function verticalLines(items: Item[]): Item[][] {
  const out: Item[][] = [];
  for (const it of [...items].sort((a, b) => b.x1 - a.x1 || a.top - b.top)) {
    const col = out.find((l) => {
      const x0 = Math.min(...l.map((i) => i.x0));
      const x1 = Math.max(...l.map((i) => i.x1));
      return Math.min(x1, it.x1) - Math.max(x0, it.x0) > 0.5 * Math.min(x1 - x0, it.x1 - it.x0);
    });
    if (col) col.push(it);
    else out.push([it]);
  }
  for (const l of out) l.sort((a, b) => a.top - b.top);
  return out.sort((a, b) => Math.max(...b.map((i) => i.x1)) - Math.max(...a.map((i) => i.x1)));
}

function lines(items: Item[]): Item[][] {
  if (VERTICAL) return verticalLines(items);
  const sorted = [...items].sort((a, b) => a.top - b.top || a.x0 - b.x0);
  const out: Item[][] = [];
  for (const it of sorted) {
    const line = out.find((l) => {
      const t = Math.min(...l.map((i) => i.top));
      const b = Math.max(...l.map((i) => i.bottom));
      return Math.min(b, it.bottom) - Math.max(t, it.top) > 0.5 * Math.min(b - t, it.bottom - it.top);
    });
    if (line) line.push(it);
    else out.push([it]);
  }
  for (const l of out) l.sort((a, b) => a.x0 - b.x0);
  return out.sort((a, b) => Math.min(...a.map((i) => i.top)) - Math.min(...b.map((i) => i.top)));
}
function joinLine(l: Item[]): string {
  if (VERTICAL) return l.map((i) => i.text).join("").trim();
  let s = "";
  for (const [i, it] of l.entries()) {
    if (i > 0) {
      const gap = it.x0 - l[i - 1].x1;
      const cjk = CJK.test(s.slice(-1)) || CJK.test(it.text[0] ?? "");
      if (gap > it.size * 0.2 && !cjk && !s.endsWith(" ") && !it.text.startsWith(" ")) s += " ";
    }
    s += it.text;
  }
  return s.trim();
}
function joinLines(ls: string[]): string {
  let s = "";
  for (const l of ls) {
    if (!s) s = l;
    else if (/\p{Ll}-$/u.test(s) && /^\p{Ll}/u.test(l)) s = `${s}\n${l}`; // keep the break: rule A joins "infor-\nmation"
    else if (CJK.test(s.slice(-1)) && CJK.test(l[0])) s += l;
    else s += ` ${l}`;
  }
  return s.replace(/[ \t]+/g, " ").trim();
}

/** Table cells: rows by line, columns split where items are far apart. */
function cells(items: Item[]): string[][] {
  return lines(items).map((l) => {
    const row: string[] = [];
    let cur: Item[] = [];
    for (const it of l) {
      if (cur.length && it.x0 - cur[cur.length - 1].x1 > it.size * 1.2) {
        row.push(joinLine(cur));
        cur = [];
      }
      cur.push(it);
    }
    if (cur.length) row.push(joinLine(cur));
    return row;
  });
}

/**
 * Reading order inside one page: recursive XY cut. Columns are cut first when each side
 * holds a tall share of the content (real columns), otherwise bands top → bottom.
 * Page furniture is ordered last so a side stamp cannot block the cuts.
 */
function order(regions: Array<{ box: Bbox; kind?: GoldKind }>, _width: number): number[] {
  const body = regions.map((_, i) => i).filter((i) => regions[i].kind !== "chrome");
  const chrome = regions.map((_, i) => i).filter((i) => regions[i].kind === "chrome");
  const B = (i: number) => regions[i].box;
  const groups = (ids: number[], lo: 0 | 1, hi: 2 | 3): number[][] => {
    const sorted = [...ids].sort((a, b) => B(a)[lo] - B(b)[lo]);
    const out: number[][] = [];
    let edge = -Infinity;
    for (const i of sorted) {
      if (out.length && B(i)[lo] < edge - 1) {
        out[out.length - 1].push(i);
        edge = Math.max(edge, B(i)[hi]);
      } else {
        out.push([i]);
        edge = B(i)[hi];
      }
    }
    return out;
  };
  const cut = (ids: number[]): number[] => {
    if (ids.length <= 1) return ids;
    const left = Math.min(...ids.map((i) => B(i)[0]));
    const right = Math.max(...ids.map((i) => B(i)[2]));
    // Full-width blocks (figures, titles, wide tables) separate bands; the rest falls between them.
    const wide = ids.filter((i) => B(i)[2] - B(i)[0] > 0.6 * (right - left)).sort((a, b) => B(a)[1] - B(b)[1]);
    if (wide.length && wide.length < ids.length) {
      const rest = ids.filter((i) => !wide.includes(i));
      const out: number[] = [];
      let prevBottom = -Infinity;
      for (const w of [...wide, -1]) {
        // Boundaries are the wide blocks' centres on both sides, so every block lands in exactly one segment.
        const top = w < 0 ? Infinity : (B(w)[1] + B(w)[3]) / 2;
        const seg = rest.filter((i) => {
          const cy = (B(i)[1] + B(i)[3]) / 2;
          return cy >= prevBottom && cy < top;
        });
        out.push(...cut(seg));
        if (w >= 0) {
          out.push(w);
          prevBottom = (B(w)[1] + B(w)[3]) / 2;
        }
      }
      return out;
    }
    const cols = groups(ids, 0, 2);
    if (cols.length > 1) return cols.flatMap(cut);
    const bands = groups(ids, 1, 3);
    if (bands.length > 1) return bands.flatMap(cut);
    return [...ids].sort((a, b) => B(a)[1] - B(b)[1] || B(a)[0] - B(b)[0]);
  };
  // Vertical writing: tiers (段) top → bottom, blocks right → left inside a tier.
  const verticalOrder = (ids: number[]) => groups(ids, 1, 3).flatMap((band) => [...band].sort((a, b) => B(b)[2] - B(a)[2]));
  const out = VERTICAL ? [...verticalOrder(body), ...chrome] : [...cut(body), ...chrome];
  if (new Set(out).size !== regions.length) throw new Error(`reading order lost blocks (${out.length}/${regions.length})`);
  return out;
}

function refGold(p: ManifestPaper): ElementGold | null {
  const dir = path.join(goldDir, p.id);
  if (p.ref === "jats" && fs.existsSync(path.join(dir, "jats.xml"))) return jatsElementGold(fs.readFileSync(path.join(dir, "jats.xml"), "utf8"), { id: p.id, license: p.license, sourceUrl: p.sourceUrl });
  if (p.ref === "latex" && fs.existsSync(path.join(dir, "element-draft.json"))) return JSON.parse(fs.readFileSync(path.join(dir, "element-draft.json"), "utf8")) as ElementGold;
  return null;
}

/** Share of `text`'s word tokens found in the best-matching reference text. */
function containment(text: string, pool: string[][]): number {
  const t = tokenize(normalize(text)).filter((x) => /[\p{L}\p{N}]/u.test(x));
  if (t.length === 0) return 1;
  let best = 0;
  for (const p of pool) {
    const bag = new Map<string, number>();
    for (const x of p) bag.set(x, (bag.get(x) ?? 0) + 1);
    let hit = 0;
    for (const x of t) {
      const c = bag.get(x) ?? 0;
      if (c) {
        hit++;
        bag.set(x, c - 1);
      }
    }
    best = Math.max(best, hit / t.length);
    if (best === 1) break;
  }
  return best;
}

const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[xs.length >> 1] : 0);
const HEAD_NUM = /^(\d+(?:\.\d+)*|[IVX]+|[A-Z])\.?\s+/;
const SENTENCE_END = /[.!?。．:：」』)）]$/u;
const SECTION = (t: string) => normalize(t).replace(HEAD_NUM, "");

for (const id of ids) {
  const p = manifest.papers.find((x) => x.id === id);
  if (!p) throw new Error(`${id} not in manifest`);
  const out = path.join(goldDir, id, "gold.json");
  if (fs.existsSync(out) && (JSON.parse(fs.readFileSync(out, "utf8")) as GoldDoc).review.length) {
    console.log(`${id}: reviewed gold exists, skipped`);
    continue;
  }
  const regionsFile = path.join(goldDir, id, "regions.json");
  if (!fs.existsSync(regionsFile)) {
    console.log(`${id}: no regions.json (run the layout model first)`);
    continue;
  }
  const model = JSON.parse(fs.readFileSync(regionsFile, "utf8")) as { pages: Region[][] };
  const pages = await extractPdfPages(path.join(goldDir, id, "source.pdf"));
  const ref = refGold(p);
  const source: GoldElement["source"] = ref ? (p.ref === "jats" ? "jats" : "latex") : "draft";
  const elements: GoldElement[] = [];
  let n = 0;
  const nextId = () => `g${String(++n).padStart(3, "0")}`;

  for (const page of pages) {
    const pno = page.pageNumber;
    // pdf.js gives vertical runs as tall items whose y is the top (visualTop is not set for them).
    const multi = page.textItems.filter((t) => t.text.trim().length >= 2);
    VERTICAL = multi.length > 0 && multi.filter((t) => t.height > t.width * 1.5).length / multi.length > 0.6;
    const all: Item[] = page.textItems.map((t) => {
      const top = VERTICAL ? t.y : typeof t.visualTop === "number" ? t.visualTop : t.y - t.height;
      return { text: t.text, x0: t.x, x1: t.x + t.width, top, bottom: top + t.height, size: t.fontSize || t.height };
    });
    // Fake bold: the same run printed 2–4 times a fraction of a point apart.
    const items = all.filter((it, i) => !all.slice(0, i).some((o) => o.text === it.text && Math.abs(o.x0 - it.x0) < 1.5 && Math.abs(o.top - it.top) < 1.5));
    const bodySize = median(items.map((it) => it.size));
    // Regions: score ≥ 0.5; a text-like region mostly inside a figure/table is figure text; duplicates dropped.
    let regs = (model.pages[pno - 1] ?? []).filter((r) => r.score >= 0.5 && KIND[r.label] !== undefined);
    const solid = regs.filter((r) => r.label === "picture" || r.label === "table");
    regs = regs.filter((r) => r.label === "picture" || r.label === "table" || !solid.some((s) => inter(s.box, r.box) > 0.6 * area(r.box)));
    regs = regs.filter((r, i) => !regs.some((o, j) => j !== i && o.label === r.label && o.score > r.score && inter(o.box, r.box) > 0.7 * area(r.box)));
    const owner = new Map<Item, number>();
    for (const it of items) {
      const cx = (it.x0 + it.x1) / 2;
      const cy = (it.top + it.bottom) / 2;
      let best = -1;
      for (const [i, r] of regs.entries()) if (contains(r.box, cx, cy) && (best < 0 || area(r.box) < area(regs[best].box))) best = i;
      if (best >= 0) owner.set(it, best);
    }
    const blocks: Array<{ kind: GoldKind; box: Bbox; text: string; items: Item[]; score: number; flagged?: string }> = regs.map((r, i) => {
      const own = items.filter((it) => owner.get(it) === i);
      return { kind: KIND[r.label], box: r.box, items: own, text: joinLines(lines(own).map(joinLine)), score: r.score, ...(r.score < 0.7 ? { flagged: `モデルの自信が低い（${r.label} ${r.score}）` } : {}) };
    });
    // A caption printed inside the model's picture/table box: split it out and trim the box.
    for (const b of [...blocks]) {
      if (b.kind !== "figure" && b.kind !== "table") continue;
      const ls = lines(b.items);
      const k = ls.findIndex((l) => /^(figure|fig\.|table|tab\.|図|表)\s*[\d０-９]/i.test(joinLine(l)));
      if (k < 0) continue;
      const capLines = [ls[k]];
      for (let j = k + 1; j < ls.length; j++) {
        const prevBottom = Math.max(...capLines[capLines.length - 1].map((it) => it.bottom));
        const top = Math.min(...ls[j].map((it) => it.top));
        if (top - prevBottom > (prevBottom - Math.min(...capLines[capLines.length - 1].map((it) => it.top))) * 1.2) break;
        capLines.push(ls[j]);
      }
      const capItems = capLines.flat();
      const capBox = union(capItems.map((it) => [it.x0, it.top, it.x1, it.bottom] as Bbox));
      b.items = b.items.filter((it) => !capItems.includes(it));
      const atTop = capBox[1] - b.box[1] < b.box[3] - capBox[3];
      b.box = atTop ? [b.box[0], capBox[3] + 2, b.box[2], b.box[3]] : [b.box[0], b.box[1], b.box[2], capBox[1] - 2];
      blocks.push({ kind: "caption", box: capBox, items: capItems, text: joinLines(capLines.map(joinLine)), score: b.score });
    }
    // Text outside every region: often page furniture, sometimes lost body text.
    const orphans = items.filter((it) => !owner.has(it));
    // Consecutive orphan lines in one column become one block.
    const groups: Item[][][] = [];
    for (const l of lines(orphans)) {
      const box = union(l.map((it) => [it.x0, it.top, it.x1, it.bottom] as Bbox));
      const g = groups.find((gr) => {
        const prev = union(gr[gr.length - 1].map((it) => [it.x0, it.top, it.x1, it.bottom] as Bbox));
        if (VERTICAL) {
          // next column to the left, starting at about the same height
          const w = prev[2] - prev[0];
          return prev[0] - box[2] < w * 1.2 && box[2] <= prev[2] && Math.abs(box[1] - prev[1]) < 3 * w;
        }
        const h = prev[3] - prev[1];
        return box[1] - prev[3] < h * 0.8 && box[1] >= prev[1] && Math.min(box[2], prev[2]) - Math.max(box[0], prev[0]) > 0.3 * Math.min(box[2] - box[0], prev[2] - prev[0]);
      });
      if (g) g.push(l);
      else groups.push([l]);
    }
    for (const g of groups) {
      const text = joinLines(g.map(joinLine));
      if (!/[\p{L}\p{N}]{2}/u.test(text)) continue;
      const its = g.flat();
      const box = union(its.map((it) => [it.x0, it.top, it.x1, it.bottom] as Bbox));
      const headingLike = !VERTICAL && g.length === 1 && text.length < 90 && !SENTENCE_END.test(text) && (/^(\d+(\.\d+)*\.?|[IVX]+\.|[A-Z]\.)\s+\S/.test(text) || (text === text.toUpperCase() && /\p{Lu}{3}/u.test(text)) || median(its.map((it) => it.size)) > bodySize * 1.15);
      const edge = box[1] < 60 || box[3] > page.height - 50 || box[2] < 45 || box[0] > page.width - 45;
      blocks.push({
        kind: headingLike && !edge ? "heading" : edge ? "chrome" : "paragraph",
        box,
        items: its,
        text,
        score: 0,
        flagged: headingLike && !edge ? "見出し？（モデルが検出せず）" : edge ? "欄外？（モデルの枠の外、ページの端）" : "モデルの枠の外の文字（図の中の文字・本文の取りこぼし）",
      });
    }
    const pageWidth = page.width;
    for (const i of order(blocks, pageWidth)) {
      const b = blocks[i];
      if (!b.text && b.kind !== "figure" && b.kind !== "table" && b.kind !== "equation") continue;
      const el: GoldElement = { id: nextId(), kind: b.kind, text: b.kind === "figure" ? "" : b.text, boxes: [{ page: pno, bbox: b.box }], source, ...(b.flagged ? { flagged: b.flagged } : {}) };
      if (b.kind === "table") {
        el.cells = cells(b.items);
        el.text = "";
        el.flagged ??= "表のセルの区切りを確認";
      }
      if (b.kind === "equation") el.text = "";
      if (b.kind === "heading") {
        const num = b.text.match(/^(\d+(?:\.\d+)*)\.?\s/);
        el.level = num ? num[1].split(".").length : 1;
      }
      elements.push(el);
    }
  }

  // Captions the model read as body text ("FIGURE 3 ...", "表 2 ...") when the page has a figure/table.
  for (const el of elements) {
    if (el.kind !== "paragraph" || !/^(figure|fig\.|table|図|表)\s*[\d０-９]+[.:：|\s]/i.test(el.text)) continue;
    if (elements.some((f) => (f.kind === "figure" || f.kind === "table") && f.boxes[0]?.page === el.boxes[0].page)) el.kind = "caption";
  }
  // "(a) ..." under a panel is a sub-figure caption, not the figure's caption.
  for (const el of elements) if ((el.kind === "caption" || el.kind === "paragraph") && /^\(?[a-z]\)\s*\S/.test(el.text) && el.text.length < 160 && elements.some((f) => f.kind === "figure" && f.boxes[0]?.page === el.boxes[0]?.page)) {
    el.kind = "subcaption";
    delete el.flagged;
  }
  // Captions → nearest figure/table on the same page; panels of one figure become one element.
  const captions = elements.filter((e) => e.kind === "caption");
  for (const cap of captions) {
    const pg = cap.boxes[0].page;
    const isTable = /^(table|tab\.?|表)\s*[\dIVX０-９]/i.test(cap.text);
    const cands = elements.filter((e) => (isTable ? e.kind === "table" : e.kind === "figure") && e.boxes[0]?.page === pg && !elements.some((c) => c.captionOf === e.id));
    const dist = (e: GoldElement) => Math.min(Math.abs(e.boxes[0].bbox[3] - cap.boxes[0].bbox[1]), Math.abs(e.boxes[0].bbox[1] - cap.boxes[0].bbox[3]));
    const best = cands.sort((a, b) => dist(a) - dist(b))[0];
    if (best && dist(best) < 160) cap.captionOf = best.id;
    else cap.flagged ??= "対応する図・表が見つからない";
    if (!/^(figure|fig\.?|table|tab\.?|図|表|写真|挿図|資料|scheme|chart|algorithm|listing)\s*[\dIVXA-Z０-９一二三四五六七八九十]/i.test(cap.text)) cap.flagged ??= "キャプションの書き出しが「図・表」でない";
  }
  for (const fig of elements.filter((e) => e.kind === "figure" && !elements.some((c) => c.captionOf === e.id))) {
    // A panel without its own caption joins the captioned figure right above or below it on the page.
    const pg = fig.boxes[0].page;
    const host = elements.find((e) => e !== fig && e.kind === "figure" && e.boxes[0]?.page === pg && elements.some((c) => c.captionOf === e.id) && Math.abs(e.boxes[0].bbox[1] - fig.boxes[0].bbox[1]) < 400);
    if (host) {
      host.boxes = [{ page: pg, bbox: union([host.boxes[0].bbox, fig.boxes[0].bbox]) }];
      host.flagged ??= "複数の枠をまとめた図。切り抜きの範囲を確認";
      fig.kind = "chrome";
      fig.text = "__drop__";
    } else fig.flagged ??= "キャプションの無い図（図の一部・ロゴ・数式の可能性）";
  }
  for (let i = elements.length - 1; i >= 0; i--) if (elements[i].text === "__drop__") elements.splice(i, 1);

  // Paragraphs running across a column or page break: one element with several boxes.
  const BODY: GoldKind[] = ["paragraph", "list-item"];
  for (let i = 0; i < elements.length; i++) {
    const a = elements[i];
    if (!BODY.includes(a.kind) || SENTENCE_END.test(a.text) || !a.text) continue;
    let j = i + 1;
    const between = (e: GoldElement) => ["figure", "table", "caption", "chrome", "footnote", "equation"].includes(e.kind) || /^(モデルの枠の外|欄外)/.test(e.flagged ?? "");
    while (j < elements.length && between(elements[j])) j++;
    const b = elements[j];
    if (!b || b.kind !== "paragraph" || b.flagged) continue;
    const lastBox = a.boxes[a.boxes.length - 1];
    // Only across a column (the next block starts higher up the page) or a page break.
    if (lastBox.page === b.boxes[0].page && b.boxes[0].bbox[1] >= lastBox.bbox[3] - 5) continue;
    if (!(/^[\p{Ll}\d(]/u.test(b.text) || CJK.test(b.text[0]))) continue;
    a.text = /\p{Ll}-$/u.test(a.text) ? `${a.text}\n${b.text}` : CJK.test(a.text.slice(-1)) ? a.text + b.text : `${a.text} ${b.text}`;
    a.boxes.push(...b.boxes);
    // Not flagged: an unfinished sentence continued in the next column / page is a strong signal.
    elements.splice(j, 1);
    i--;
  }

  // Page furniture repeated on several pages (running heads, journal name, page numbers) needs no review.
  const chromeKey = (t: string) => normalize(t).replace(/\d+/g, "#");
  const chromeCount = new Map<string, number>();
  for (const e of elements) if (e.kind === "chrome") chromeCount.set(chromeKey(e.text), (chromeCount.get(chromeKey(e.text)) ?? 0) + 1);
  for (const e of elements) if (e.kind === "chrome" && e.flagged && ((chromeCount.get(chromeKey(e.text)) ?? 0) >= 2 || /^[\d\s#-]+$/.test(chromeKey(e.text)))) delete e.flagged;
  // A line that is only e-mail addresses is a contact line.
  const emailOnly = (t: string) => {
    const parts = t.replace(/^(e-?mail|email|メール)\s*[:：]?\s*/i, "").split(/[\s,;]+/).filter(Boolean);
    return parts.length > 0 && parts.every((x) => /^[{(]?[\w.+,-]+[})]?@[\w-]+(\.[\w-]+)+[.)]?$/.test(x));
  };
  for (const e of elements) if ((e.kind === "paragraph" || e.kind === "chrome") && emailOnly(e.text)) {
    e.kind = "email";
    delete e.flagged;
  }
  // Abstract, references, front matter by position.
  let section = "";
  let firstHeadingSeen = false;
  const realSection = (t: string) => /^(\d+(\.\d+)*\.?|[IVX]+\.)\s*\S/.test(t) || /^(introduction|background|はじめに|序論|緒言|まえがき)$/.test(SECTION(t));
  for (const el of elements) {
    if (el.kind === "heading") {
      section = SECTION(el.text);
      if (!firstHeadingSeen && el.boxes[0]?.page === 1 && !realSection(el.text) && !/^(abstract|summary|要旨|概要|抄録|要約|keywords?|キーワード|ccs concepts)$/.test(section)) {
        el.flagged = "題名・別の言語の題名？（表題・著者のタブに入れて削除）";
        continue;
      }
      if (realSection(el.text)) firstHeadingSeen = true;
      continue;
    }
    if (/^(abstract|summary|要旨|概要|抄録|要約)$/.test(section) && el.kind === "paragraph") el.kind = "abstract";
    else if (/^(references|bibliography|literature cited|参考文献|引用文献|文献)$/.test(section) && (el.kind === "paragraph" || el.kind === "list-item")) el.kind = "reference";
    else if (!firstHeadingSeen && el.boxes[0]?.page === 1 && el.kind === "paragraph" && !el.flagged) {
      if (/^(abstract|summary)[\s.:—-]/i.test(el.text) || /^(要旨|概要|あらまし)/.test(el.text)) el.kind = "abstract";
      else if (el.text.length >= 150 && !/^(abstract|summary|要旨|概要|抄録|要約|keywords?|キーワード|ccs concepts)$/.test(section)) {
        el.kind = "abstract";
        el.flagged = "要旨？（見出しの無い要旨として扱った）";
      } else if (el.text.length < 200) el.flagged = "表題まわりの文字（著者・所属なら「表題・著者」タブに入れて削除）";
    }
  }

  // Against the publisher / LaTeX source.
  if (ref) {
    const pool = [...ref.paragraphs, ...ref.footnotes, ...ref.figures.map((f) => f.caption), ...ref.tables.map((t) => t.caption)].map((t) => tokenize(normalize(t)).filter((x) => /[\p{L}\p{N}]/u.test(x)));
    const heads = new Set(ref.headings.map((h) => SECTION(h.text)));
    for (const el of elements) {
      if (el.flagged) continue;
      if (["paragraph", "abstract", "list-item", "caption", "footnote"].includes(el.kind) && containment(el.text, pool) < 0.85) el.flagged = "原稿と一致しない（混入・欠け・欄外の可能性）";
      if (el.kind === "heading" && !heads.has(SECTION(el.text))) el.flagged = "原稿の見出しに無い";
    }
  }

  const titleEl = elements.find((e) => e.kind === "title");
  const doc: GoldDoc = {
    version: 2,
    id,
    stratum: p.stratum,
    split: p.split,
    license: p.license,
    sourceUrl: p.sourceUrl,
    pdfSha256: p.pdfSha256,
    pages: pages.length,
    meta: {
      title: ref?.title || titleEl?.text || "",
      authors: (ref?.authors ?? []).map((name) => ({ name, affiliations: [] })),
      affiliations: ref?.affiliations ?? [],
      emails: ref?.emails?.length ? ref.emails : [...new Set(pages.slice(0, 2).flatMap((pg) => pg.textItems.map((t) => t.text).join(" ").match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? []))],
      venue: ref?.venue ?? null,
      doi: ref?.doi ?? null,
      lang: p.lang,
    },
    elements: elements.filter((e) => e.kind !== "title"),
    review: [],
  };
  // draft.json is the pristine draft the review screen's "最初からやり直す" restores.
  fs.writeFileSync(path.join(goldDir, id, "draft.json"), `${JSON.stringify(doc, null, 1)}\n`);
  if (fs.existsSync(out) && !args.includes("--force")) {
    console.log(`${id}: gold.json exists, only draft.json refreshed (use --force to replace gold.json)`);
    continue;
  }
  fs.writeFileSync(out, `${JSON.stringify(doc, null, 1)}\n`);
  const flagged = doc.elements.filter((e) => e.flagged);
  const reasons = new Map<string, number>();
  for (const e of flagged) reasons.set(e.flagged!.replace(/（.*/, ""), (reasons.get(e.flagged!.replace(/（.*/, "")) ?? 0) + 1);
  console.log(`${id}: ${doc.elements.length} elements, ${flagged.length} flagged — ${[...reasons].map(([k, v]) => `${k} ${v}`).join(", ")}`);
}
