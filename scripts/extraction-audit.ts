/**
 * Extraction integrity audit on the app's extraction path (local only).
 *
 *   npx vite-node --script scripts/extraction-audit.ts -- --corpus fieldgold [--ids a,b] [--limit N] [--out name]
 *
 * Runs the same steps as extractAcademicPdf (page extraction, extractFromPages,
 * CRF references) for every PDF of a corpus and records each visible text
 * block with the translation-input warning the Reader shows ("段落の末尾が欠けて
 * いる可能性があります…原文を表示しています"). Writes per-document block dumps
 * and a summary under the gitignored test-data/extraction-audit/<out>/.
 *
 * Corpora: fieldgold (CC-licensed field-gold PDFs), realpapers (local
 * test-data/real-papers), paragold (Europe PMC with JATS), elementgold (arXiv /
 * ACL Anthology element gold, scripts/fetch-element-gold.ts). Nothing leaves the machine.
 */
import fs from "node:fs";
import path from "node:path";
import { enhanceReferencesWithCrf } from "../src/services/pdfExtraction/crf/applyReferences";
import { loadNodeCrfRuntime } from "../src/services/pdfExtraction/crf/nodeRuntime";
import { extractFromPages } from "../src/services/pdfExtraction/pipeline/extractAcademicPdf";
import { figureImageRect, figureLookupKey } from "../src/services/pdfLayout";
import { extractPdfPages } from "../src/test/readingOrder/extractPdf";
import { auditSplit } from "../src/evaluation/extractionAudit/split";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const corpus = arg("corpus") ?? "fieldgold";
const ids = arg("ids")?.split(",");
const limit = Number(arg("limit") ?? Infinity);
const outDir = path.join(root, "test-data/extraction-audit", arg("out") ?? corpus);

type Doc = { id: string; pdf: string; language?: string };

function documents(): Doc[] {
  if (corpus === "fieldgold") {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, "test-fixtures/field-gold/manifest.json"), "utf8")) as { documents: Array<{ id: string }> };
    return manifest.documents.flatMap((d) => {
      const goldPath = path.join(root, "test-data/field-gold", d.id, "gold.json");
      if (!fs.existsSync(goldPath)) return [];
      const gold = JSON.parse(fs.readFileSync(goldPath, "utf8")) as { pdfPath: string; language: string };
      return [{ id: d.id, pdf: path.join(root, gold.pdfPath), language: gold.language }];
    });
  }
  if (corpus === "realpapers") {
    const dir = path.join(root, "test-data/real-papers");
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".pdf"))
      .sort()
      .map((f) => ({ id: `real-${f.replace(/\.pdf$/, "")}`, pdf: path.join(dir, f) }));
  }
  if (corpus === "paragold") {
    // CC-licensed Europe PMC PDFs with publisher JATS (scripts/fetch-paragraph-gold.ts).
    const list = JSON.parse(fs.readFileSync(path.join(root, "test-data/paragraph-gold/index.json"), "utf8")) as Array<{ id: string; pdf: string }>;
    return list.map((d) => ({ id: d.id, pdf: path.join(root, d.pdf), language: "en" }));
  }
  if (corpus === "elementgold") {
    // GOLD_DIR=hci-gold reads another element-gold set laid out the same way (test-data/<dir>/index.json, <id>/source.pdf).
    const goldDir = path.join(root, "test-data", process.env.GOLD_DIR ?? "element-gold");
    const list = JSON.parse(fs.readFileSync(path.join(goldDir, "index.json"), "utf8")) as Array<{ id: string }>;
    return list.map((d) => ({ id: d.id, pdf: path.join(goldDir, d.id, "source.pdf"), language: "en" }));
  }
  if (corpus === "coregold") {
    // Reviewed core gold v2 (private repo ReijiHARADA/versio-gold cloned to test-data/core-gold; PDFs gitignored there).
    const dir = path.join(root, "test-data/core-gold");
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")) as { papers: Array<{ id: string; lang?: string }> };
    return manifest.papers
      .filter((d) => fs.existsSync(path.join(dir, d.id, "source.pdf")))
      .map((d) => ({ id: d.id, pdf: path.join(dir, d.id, "source.pdf"), language: d.lang ?? "en" }));
  }
  throw new Error(`unknown corpus ${corpus}`);
}

export type AuditBlock = {
  id: string;
  type: string;
  order: number;
  page: number;
  section: string;
  text: string;
  warning: string | null;
  translatable: boolean;
  /** Table blocks: native cell texts (metadata.tableRows) the Reader can show. */
  cells?: string[];
  /** Page boxes [x0, y0, x1, y1] in the extractor's page coordinates (core gold v2 scores figure crops with these). */
  boxes?: Array<{ page: number; bbox: [number, number, number, number] }>;
  /** Figures / tables: the image crop the Reader shows (none = no image, the caption only). */
  crop?: { page: number; bbox: [number, number, number, number] };
  /** The first line starts indented against the block's other lines on its page (a typeset paragraph start). */
  indent?: boolean;
  /** The last line ends well short of the block's line width (a typeset paragraph end). */
  shortEnd?: boolean;
  /** A blank band above the first line, after the previous paragraph's last line in the same column (a block-style paragraph start). */
  spaced?: boolean;
};

const lastLineShort = (boxes: Array<{ page: number; y: number; width: number }>): boolean => {
  const page = boxes.at(-1)?.page;
  const own = boxes.filter((box) => box.page === page);
  if (own.length < 2) return false;
  const last = own.reduce((low, box) => (box.y > low.y ? box : low));
  return last.width < Math.max(...own.map((box) => box.width)) * 0.8;
};

const firstLineIndented = (boxes: Array<{ page: number; x: number; height: number }>): boolean => {
  const [first, ...rest] = boxes;
  const others = rest.filter((box) => box.page === first?.page);
  if (!first || others.length === 0) return false;
  const shift = first.x - Math.min(...others.map((box) => box.x));
  return shift >= Math.max(3, first.height * 0.35) && shift <= first.height * 4;
};

// Text blocks carry the Reader's text; other blocks (figure, table, equation,
// list, code, reference) are kept as context so a paragraph's neighbours are known.
const TEXT_TYPES = new Set(["paragraph", "heading", "footnote"]);

await loadNodeCrfRuntime();
fs.mkdirSync(path.join(outDir, "docs"), { recursive: true });
// --shard k/n: run every n-th document (several processes in parallel share one run directory).
const [shardK, shardN] = (arg("shard") ?? "0/1").split("/").map(Number);
const docs = documents().filter((d) => !ids || ids.includes(d.id)).slice(0, limit).filter((_, i) => i % shardN === shardK);
const summary: Array<Record<string, unknown>> = [];
for (const [n, doc] of docs.entries()) {
  try {
    const started = performance.now();
    const pages = await extractPdfPages(doc.pdf);
    const result = extractFromPages({ pages, paperId: doc.id, filePath: doc.pdf, fileHash: doc.id, metadata: { pageCount: pages.length } });
    await enhanceReferencesWithCrf(result, pages, loadNodeCrfRuntime);
    const sectionTitle = new Map(result.sections.map((s) => [s.id, `${s.normalizedKind}:${s.originalTitle ?? ""}`]));
    const textBlocks = result.blocks.filter((b) => b.type === "paragraph" && b.boundingBoxes.length > 0);
    const spacedIds = new Set<string>();
    textBlocks.forEach((b, k) => {
      const prev = textBlocks[k - 1];
      const first = b.boundingBoxes[0];
      if (!prev || !first) return;
      const above = prev.boundingBoxes.filter((box) => box.page === first.page && box.y < first.y &&
        Math.min(box.x + box.width, first.x + first.width) - Math.max(box.x, first.x) > first.width * 0.5);
      if (above.length === 0) return;
      const last = above.reduce((low, box) => (box.y > low.y ? box : low));
      const pitch = first.height;
      if (first.y - (last.y + last.height) >= pitch * 0.6 && first.y - (last.y + last.height) <= pitch * 3) spacedIds.add(b.id);
    });
    // The Reader's figure / table image is cropped by figureImageRect (pdfService.extractFigureImages); the same geometry, without rendering.
    const crops = new Map<string, { page: number; bbox: [number, number, number, number] }>();
    for (const caption of result.layoutBlocks) {
      if (caption.role !== "figure_caption" && caption.role !== "table_caption") continue;
      const layout = result.layouts[caption.pageStart - 1];
      const crop = layout ? figureImageRect(caption, result.layoutBlocks, layout) : null;
      if (crop) crops.set(figureLookupKey(caption.text, caption.pageStart), { page: crop.page, bbox: [crop.x, crop.y, crop.x + crop.width, crop.y + crop.height] });
    }
    const cropFor = (b: (typeof result.blocks)[number]) => {
      if (b.type !== "figure" && b.type !== "table") return undefined;
      const key = String(b.metadata.figureKey ?? "") || figureLookupKey(String(b.metadata.captionOriginal ?? ""), b.pageStart);
      return crops.get(key);
    };
    const blocks: AuditBlock[] = result.blocks
      .filter((b) => !TEXT_TYPES.has(b.type) || (b.original ?? "").trim())
      .map((b) => ({
        id: b.id,
        type: b.type,
        order: b.order,
        page: b.pageStart,
        section: sectionTitle.get(b.sectionId ?? "") ?? "",
        text: (b.original ?? "").replace(/\s+/g, " ").trim(),
        warning: typeof b.metadata.translationInputWarning === "string" ? b.metadata.translationInputWarning : null,
        translatable: b.translationStatus !== "skipped",
        ...(b.type === "paragraph" && firstLineIndented(b.boundingBoxes) ? { indent: true } : {}),
        ...(b.type === "paragraph" && lastLineShort(b.boundingBoxes) ? { shortEnd: true } : {}),
        ...(spacedIds.has(b.id) ? { spaced: true } : {}),
        ...(Array.isArray(b.metadata.tableRows) ? { cells: (b.metadata.tableRows as Array<Array<{ text: string }>>).flat().map((c) => c.text) } : {}),
        // figures / tables: the crop region (what the Reader shows), not the caption lines
        ...(cropFor(b) ? { crop: cropFor(b) } : {}),
        boxes: ((Array.isArray(b.metadata.regionBoundingBoxes) && b.metadata.regionBoundingBoxes.length ? b.metadata.regionBoundingBoxes : b.boundingBoxes) as typeof b.boundingBoxes).map((r) => ({ page: r.page, bbox: [r.x, r.y, r.x + r.width, r.y + r.height] as [number, number, number, number] })),
      }));
    fs.writeFileSync(path.join(outDir, "docs", `${doc.id}.json`), JSON.stringify({ id: doc.id, language: doc.language ?? null, split: auditSplit(doc.id), pages: pages.length, paper: { title: result.paper.titleOriginal, authors: result.paper.authors, affiliations: (result.paper.affiliations ?? []).map((a) => a.name), publication: result.paper.publication, doi: result.paper.doi ?? null }, blocks }, null, 1));
    const paragraphs = blocks.filter((b) => b.type === "paragraph");
    summary.push({
      id: doc.id,
      split: auditSplit(doc.id),
      language: doc.language ?? null,
      pages: pages.length,
      paragraphs: paragraphs.length,
      warned: paragraphs.filter((b) => b.warning).length,
      ms: Math.round(performance.now() - started),
    });
    process.stdout.write(`\r${n + 1}/${docs.length}`);
  } catch (error) {
    summary.push({ id: doc.id, error: String((error as Error)?.message ?? error).slice(0, 200) });
  }
}
fs.writeFileSync(path.join(outDir, shardN > 1 ? `summary-${shardK}.json` : "summary.json"), JSON.stringify(summary, null, 1));
const ok = summary.filter((s) => !s.error) as Array<{ paragraphs: number; warned: number }>;
const total = ok.reduce((a, s) => a + s.paragraphs, 0);
const warned = ok.reduce((a, s) => a + s.warned, 0);
console.log(`\n${ok.length}/${docs.length} docs, paragraphs ${total}, warned ${warned} (${((100 * warned) / Math.max(1, total)).toFixed(1)}%) → ${path.relative(root, outDir)}`);
