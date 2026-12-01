// SPIKE: print layout blocks of one page with/without model regions. usage: lm-trace.ts <pdf> <docId> <page>
import fs from "node:fs";
import path from "node:path";
import { extractPdfPages } from "../src/test/readingOrder/extractPdf";
import { reconstructDocument } from "../src/services/pdfLayout";
const [pdf, id, page] = process.argv.slice(2).filter((a) => a !== "--");
const pages = await extractPdfPages(pdf);
if (process.env.LAYOUT_MODEL) {
  const f = path.join(import.meta.dirname, "../test-data/extraction-audit/layout-regions", process.env.LAYOUT_MODEL_DIR ?? "heron", `${id}.json`);
  const data = JSON.parse(fs.readFileSync(f, "utf8")) as { pages: unknown[][] };
  (globalThis as Record<string, unknown>).__layoutModelRegions = new Map(data.pages.map((r, i) => [i + 1, r]));
}
const { blocks } = reconstructDocument(pages) as unknown as { blocks: Array<{ role: string; pageStart: number; text: string; lines: Array<{ y: number; x: number }> }> };
for (const b of blocks.filter((b) => b.pageStart === Number(page))) console.log(b.role.padEnd(14), b.lines.slice(0, 3).map((l) => `${Math.round(l.y)}:${(l as { modelRegion?: string }).modelRegion ?? "-"}`).join(",").padEnd(60), `y${Math.round(b.lines[0].y)} x${Math.round(b.lines[0].x)}`.padEnd(10), b.text.slice(0, 70).replace(/\n/g, " | "));
