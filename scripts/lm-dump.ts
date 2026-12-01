// SPIKE: dump final paper blocks of one PDF. usage: lm-dump.ts <pdf> <regionsId> [pages e.g. 1-3]
import fs from "node:fs";
import path from "node:path";
import { extractPdfPages } from "../src/test/readingOrder/extractPdf";
import { extractFromPages } from "../src/services/pdfExtraction/pipeline/extractAcademicPdf";
const [pdf, id, range = "1-99"] = process.argv.slice(2).filter((a) => a !== "--");
const [lo, hi] = range.split("-").map(Number);
const pages = await extractPdfPages(pdf);
if (process.env.LAYOUT_MODEL) {
  const f = path.join(import.meta.dirname, "../test-data/extraction-audit/layout-regions", process.env.LAYOUT_MODEL_DIR ?? "heron-int8", `${id}.json`);
  const data = JSON.parse(fs.readFileSync(f, "utf8")) as { pages: unknown[][] };
  (globalThis as Record<string, unknown>).__layoutModelRegions = new Map(data.pages.map((r, i) => [i + 1, r]));
}
const r = extractFromPages({ pages, paperId: id, filePath: pdf, fileHash: id, metadata: { pageCount: pages.length } });
if (process.env.CANON) for (const n of r.canonical.nodes) if (n.pageStart >= lo && n.pageStart <= hi) console.log(`C p${n.pageStart} ${n.role.padEnd(14)} ${JSON.stringify(n.boundingBoxes.slice(0, 2).map((b) => [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]))} ${String(n.confidence).slice(0, 4).padEnd(5)} ${(n.text ?? "").replace(/\s+/g, " ").slice(0, 80)}`);
const p = r.paper as unknown as Record<string, unknown>;
console.log("KEYS", Object.keys(p).join(","), "TITLE", p.titleOriginal ?? p.title ?? (p.metadata as Record<string, unknown> | undefined)?.title, "| AUTHORS", JSON.stringify(p.authors).slice(0, 300), "| AFFS", JSON.stringify(p.affiliations ?? null).slice(0, 300));
for (const b of r.blocks) {
  if (b.pageStart < lo || b.pageStart > hi) continue;
  const m = b.metadata as Record<string, unknown>;
  const warn = String(m.warning ?? m.extractionWarning ?? m.qualityWarning ?? "");
  const t = (b.original ?? "").replace(/\s+/g, " ");
  console.log(`p${b.pageStart} ${b.type.padEnd(12)} ${b.translationStatus === "skipped" ? "SK " : "   "}${String(b.extractionConfidence ?? "").slice(0, 4).padEnd(5)}${warn.slice(0, 16).padEnd(17)}${process.env.FULL ? t : t.slice(0, 90)}`);
}
if (process.env.FIGS) for (const b of r.blocks.filter((b) => b.type === "figure" || b.type === "table")) console.log("F", b.type, b.pageStart, JSON.stringify(b.boundingBoxes.map((x) => [Math.round(x.x), Math.round(x.y), Math.round(x.width), Math.round(x.height), x.page])), JSON.stringify((b.metadata.regionBoundingBoxes as Array<{ x: number; y: number; width: number; height: number }> | undefined)?.map((x) => [Math.round(x.x), Math.round(x.y), Math.round(x.x + x.width), Math.round(x.y + x.height)])), String(b.metadata.imageUrl ?? "").slice(0, 30), (b.original ?? "").slice(0, 40));
