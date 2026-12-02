import type { FigureMetadata, Paper, PaperBlock, TableMetadata } from "../../types/paper";
import { correspondingOriginal, type NoteCitation } from "../../services/notes/citation";
import type { CitationGrab } from "./selection/useCitationDragSource";

/** The caption as the Reader shows it ("Figure 2 …"), instead of the block text that can carry table cells. */
function figureCaption(block: PaperBlock): { text: string; original: string | null } | null {
  const meta = (block.metadata ?? {}) as Partial<FigureMetadata & TableMetadata>;
  const label = String(meta.figureNumber ?? meta.tableNumber ?? "").trim();
  const ja = meta.captionTranslated?.trim();
  const en = meta.captionOriginal?.trim();
  const join = (caption: string) => (label && !caption.startsWith(label) ? `${label} ${caption}` : caption);
  if (!ja && !en) return null;
  return { text: join(ja || en!), original: ja && en ? join(en) : null };
}

/** The picture (or, for a table without one, the cells) a figure citation carries into a note. */
function figureSource(block: PaperBlock): { image: string | null; tableRows: string[][] | null } {
  const meta = (block.metadata ?? {}) as Partial<FigureMetadata & TableMetadata>;
  const image = typeof meta.imageUrl === "string" && meta.imageUrl && !/^https?:/.test(meta.imageUrl) ? meta.imageUrl : null;
  const rows = !image && block.type === "table" && Array.isArray(meta.tableRows)
    ? meta.tableRows.filter((row) => Array.isArray(row) && row.length > 0).map((row) => row.map((c) => c?.text ?? ""))
    : [];
  return { image, tableRows: rows.length ? rows : null };
}

/** Selected text or a figure dragged out of the paper, as a citation in a note. */
export function blockCitation(paper: Paper, block: PaperBlock, grab: CitationGrab): NoteCitation {
  const caption = block.translated?.trim() || block.original?.trim() || "";
  const text = grab.kind === "text" ? grab.text : caption || (block.type === "table" ? "表" : "図");
  const fromTranslation = grab.kind === "text" ? grab.fromTranslation : Boolean(block.translated?.trim());
  return {
    paperId: paper.id,
    blockId: block.id,
    kind: grab.kind,
    text,
    original:
      fromTranslation && block.original
        ? grab.kind === "text" && block.translated
          ? correspondingOriginal(block.translated, block.original, grab.text)
          : block.original
        : null,
    page: block.pageStart || null,
    ...(grab.kind === "figure" ? figureSource(block) : {}),
    ...(grab.kind === "figure" ? figureCaption(block) : {}),
    title: paper.titleOriginal ?? paper.titleTranslated ?? "",
    authors: paper.authors ?? [],
    year: paper.year ?? null,
    doi: paper.doi ?? null,
  };
}
