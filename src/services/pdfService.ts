import type { TextItem, TextMarkedContent } from "pdfjs-dist/types/src/display/api";
import { openPdfDocument, pdfjsLib } from "./pdfjsRuntime";
import { classifyPdfOpenError } from "./pdfOpenError";
import type { ExtractionEvidence } from "./pdfExtraction/types";
import {
  assignRectsToRegions,
  figureImageRect,
  figureLookupKey,
  type LayoutBlock,
  type PageColumnLayout,
} from "./pdfLayout";

// Figure images are an enhancement: native text, captions, and reconstructed
// table cells remain useful when a PDF.js graphics stream cannot be rendered.
// Never let one pathological vector page hold the entire paper import open.
const FIGURE_PAGE_OPERATION_TIMEOUT_MS = 15_000;
// A table without a reliable native cell grid has no useful text fallback,
// whereas a figure still has its caption. Give table-bearing pages one longer
// bounded chance to rasterize, but retain a finite limit for import latency.
const TABLE_PAGE_RENDER_TIMEOUT_MS = 45_000;
// Figure/table images are optional presentation assets. A document with many
// pathological vector pages must still finish import promptly; this budget is
// shared by every page/caption operation in one extraction pass.
const FIGURE_DOCUMENT_OPERATION_TIMEOUT_MS = 45_000;
// A page with several captions is typically a dense multi-panel/vector layout.
// Rendering its whole page just to crop one missing asset can block the
// renderer synchronously (Canvas work cannot be interrupted by a Promise
// timeout). Embedded images are still collected on these pages; when a crop
// is unavailable the Reader uses the already-extracted caption or native
// table-cell fallback rather than holding the entire import open.
const MAX_CAPTIONS_FOR_PAGE_RASTER_FALLBACK = 3;

export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string,
  onTimeout?: () => void
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => {
        try {
          onTimeout?.();
        } finally {
          reject(new Error(message));
        }
      }, timeoutMs);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export type ExtractedTextItem = {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontName: string;
  page: number;
  /** Native text-matrix rotation in degrees, when supplied by the PDF. */
  rotation?: number;
  /** Top edge of the rendered glyph rectangle, in displayed page coordinates. */
  visualTop?: number;
};

/**
 * Share of a page's text that sits on a native ~90° matrix. A whole page
 * printed sideways (a landscape table in a portrait document) is a different
 * situation from a few rotated glyphs on an otherwise horizontal page, and the
 * layout pipeline needs to know which one it is reading.
 */
export function dominantNativeTextRotation(items: { transform: number[] }[]): number {
  let rotated = 0;
  let total = 0;
  for (const item of items) {
    const tx = item.transform;
    if (!tx || tx.length < 6) continue;
    total += 1;
    if (Math.abs((Math.atan2(tx[1]!, tx[0]!) * 180) / Math.PI) >= 45) rotated += 1;
  }
  if (total === 0) return 0;
  return rotated / total >= 0.6 ? 90 : 0;
}

/** Convert a PDF.js text item into the page's displayed coordinate system. */
/**
 * Japanese fonts often map kanji glyphs to the Kangxi Radicals / CJK Radicals Supplement blocks (`⼈⽂情報学`,
 * `⼀部該当`) instead of the unified ideographs a reader, search and translation expect (`人文情報学`). Their
 * compatibility decomposition is the ideograph.
 */
export function normalizeGlyphText(text: string): string {
  return /[\u2E80-\u2EFF\u2F00-\u2FDF]/u.test(text) ? text.replace(/[\u2E80-\u2EFF\u2F00-\u2FDF]/gu, (c) => c.normalize("NFKC")) : text;
}

export function textItemGeometry(
  item: { transform: number[]; width: number; height: number },
  viewport: { height: number; convertToViewportPoint: (x: number, y: number) => number[] },
  pageRotation = 0,
  dominantNativeRotation = 0,
): { x: number; y: number; width: number; height: number; rotation: number; visualTop: number } {
  const tx = item.transform;
  const nativeRotation = (Math.atan2(tx[1], tx[0]) * 180) / Math.PI;
  const fontScale = Math.max(0.001, Math.hypot(tx[0], tx[1]));
  const xVector: [number, number] = [tx[0] / fontScale * item.width, tx[1] / fontScale * item.width];
  const yVector: [number, number] = [tx[2] / fontScale * item.height, tx[3] / fontScale * item.height];
  const origin: [number, number] = [tx[4], tx[5]];
  const points = [
    origin,
    [origin[0] + xVector[0], origin[1] + xVector[1]],
    [origin[0] + yVector[0], origin[1] + yVector[1]],
    [origin[0] + xVector[0] + yVector[0], origin[1] + xVector[1] + yVector[1]],
  ] as [number, number][];
  const viewportPoints = points.map(([x, y]) => viewport.convertToViewportPoint(x, y));
  const xs = viewportPoints.map(([x]) => x);
  const ys = viewportPoints.map(([, y]) => y);

  // Horizontal text uses its baseline convention throughout the legacy layout
  // pipeline. A native 90° text matrix on an otherwise horizontal page (the
  // arXiv side copyright stamp) must instead use the transformed
  // quadrilateral; treating item.width as a horizontal extent there creates a
  // page-wide hit box. A page whose text is *predominantly* rotated is a
  // sideways-printed page: every item shares the rotation, so the baseline
  // convention still orders and groups it consistently, and switching that
  // page to narrow vertical boxes instead shreds its table regions and glues
  // neighbouring prose onto header rows.
  const sidewaysPage = Math.abs(dominantNativeRotation) >= 45;
  if (!pageRotation && (Math.abs(nativeRotation) < 45 || sidewaysPage)) {
    return {
      x: tx[4], y: viewport.height - tx[5], width: item.width, height: item.height,
      rotation: Math.round(nativeRotation * 100) / 100,
      // Overlay consumers still need the true glyph top. Subtracting the
      // aggregate height from a rotated baseline does not give one, so take it
      // from the transformed rectangle whenever the item is actually rotated.
      visualTop: Math.abs(nativeRotation) < 45
        ? viewport.height - tx[5] - item.height
        : Math.min(...ys),
    };
  }
  const normalizedRotation = ((nativeRotation - pageRotation + 540) % 360) - 180;
  return {
    x: Math.min(...xs),
    // A rotated native text matrix has no useful horizontal baseline for the
    // layout pipeline.  Keeping its bottom edge as `y` while also retaining
    // its full vertical extent makes table-cell regions run beyond the page
    // bottom.  Use the actual glyph top, as we already do for rotated pages.
    // Horizontal text intentionally retains the legacy baseline convention.
    y: Math.min(...ys),
    width: Math.max(0.1, Math.max(...xs) - Math.min(...xs)),
    height: Math.max(0.1, Math.max(...ys) - Math.min(...ys)),
    rotation: Math.round(normalizedRotation * 100) / 100,
    // Preserve the actual screen top explicitly so overlay consumers never
    // have to infer it from the horizontal-text baseline convention.
    visualTop: Math.min(...ys),
  };
}

export type PdfGraphicsPrimitive = {
  kind: "rectangle" | "line";
  orientation?: "horizontal" | "vertical" | "other";
  x: number;
  y: number;
  width: number;
  height: number;
  /** Native path geometry; independent from extracted text. */
  confidence: number;
};

export type TableRegionSignature = {
  bbox: { x: number; y: number; width: number; height: number };
  columnX: number[];
  rowSpacing: number[];
  horizontalRules: number;
  verticalRules: number;
  fontNames: string[];
  fontSize: number;
};

export function tableRegionSignatureSimilarity(a: TableRegionSignature, b: TableRegionSignature): number {
  const ratio = (x: number, y: number) => Math.min(x, y) / Math.max(x, y, 1);
  const columns = ratio(a.columnX.length, b.columnX.length);
  const rows = ratio(a.rowSpacing.length, b.rowSpacing.length);
  const width = ratio(a.bbox.width, b.bbox.width);
  const height = ratio(a.bbox.height, b.bbox.height);
  const rules = ratio(a.horizontalRules + a.verticalRules, b.horizontalRules + b.verticalRules);
  const fonts = a.fontNames.some((font) => b.fontNames.includes(font)) ? 1 : 0;
  return columns * 0.25 + rows * 0.2 + width * 0.2 + height * 0.15 + rules * 0.15 + fonts * 0.05;
}

/** Conservative bounded continuation signal; callers must still require page adjacency and text evidence. */
export function isLikelyTableContinuation(
  previous: TableRegionSignature,
  next: TableRegionSignature,
  similarityThreshold = 0.72
): boolean {
  const similarity = tableRegionSignatureSimilarity(previous, next);
  const hasStructuralEvidence = (next.horizontalRules + next.verticalRules) >= 2 || next.columnX.length >= 3;
  return similarity >= similarityThreshold && hasStructuralEvidence;
}

export function graphicsEvidenceBounds(graphics: PdfGraphicsPrimitive[]): TableRegionSignature["bbox"] | null {
  if (graphics.length === 0) return null;
  const minX = Math.min(...graphics.map((item) => item.x));
  const minY = Math.min(...graphics.map((item) => item.y));
  const maxX = Math.max(...graphics.map((item) => item.x + item.width));
  const maxY = Math.max(...graphics.map((item) => item.y + item.height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** Projects a prior region's horizontal extent onto the next page for audit-only candidate search. */
export function projectTableRegionBounds(
  previous: TableRegionSignature["bbox"],
  pageWidth: number,
  pageHeight: number,
  verticalPadding = 24
): TableRegionSignature["bbox"] {
  const x = Math.max(0, Math.min(previous.x, pageWidth));
  const width = Math.max(0, Math.min(previous.width, pageWidth - x));
  return { x, y: 0, width, height: Math.max(0, pageHeight - verticalPadding) };
}

export function buildProjectedTableSignature(
  textItems: ExtractedTextItem[],
  graphics: PdfGraphicsPrimitive[],
  bounds: TableRegionSignature["bbox"]
): TableRegionSignature | null {
  const items = textItems.filter((item) => item.x + item.width >= bounds.x && item.x <= bounds.x + bounds.width &&
    item.y + item.height >= bounds.y && item.y <= bounds.y + bounds.height);
  const paths = graphics.filter((item) => item.x + item.width >= bounds.x && item.x <= bounds.x + bounds.width &&
    item.y + item.height >= bounds.y && item.y <= bounds.y + bounds.height);
  return buildTableRegionSignature(items, paths);
}

/** Builds a format-agnostic table signature from native text and vector evidence. */
export function buildTableRegionSignature(
  textItems: ExtractedTextItem[],
  graphics: PdfGraphicsPrimitive[] = []
): TableRegionSignature | null {
  if (textItems.length < 2) return null;
  const xs = [...new Set(textItems.map((item) => Math.round(item.x * 2) / 2))].sort((a, b) => a - b);
  const ys = [...new Set(textItems.map((item) => Math.round(item.y * 2) / 2))].sort((a, b) => a - b);
  const minX = Math.min(...textItems.map((item) => item.x));
  const minY = Math.min(...textItems.map((item) => item.y));
  const maxX = Math.max(...textItems.map((item) => item.x + item.width));
  const maxY = Math.max(...textItems.map((item) => item.y + item.height));
  const fontNames = [...new Set(textItems.map((item) => item.fontName).filter(Boolean))].sort();
  const horizontalRules = graphics.filter((item) => item.kind === "line" && item.orientation === "horizontal").length;
  const verticalRules = graphics.filter((item) => item.kind === "line" && item.orientation === "vertical").length;
  return {
    bbox: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
    columnX: xs,
    rowSpacing: ys.slice(1).map((y, index) => y - ys[index]),
    horizontalRules,
    verticalRules,
    fontNames,
    fontSize: textItems.reduce((sum, item) => sum + item.fontSize, 0) / textItems.length,
  };
}

/** Derives a bounded signature for the region immediately below a table caption. */
export function buildCaptionAnchoredTableSignature(
  textItems: ExtractedTextItem[],
  graphics: PdfGraphicsPrimitive[] = [],
  captionPattern: RegExp = /^\s*table\s+\d+/i,
  maxHeight = 420
): TableRegionSignature | null {
  const caption = textItems
    .filter((item) => captionPattern.test(item.text) ||
      (/^\s*table\s*$/i.test(item.text) && textItems.some((other) =>
        other !== item && /\d+/.test(other.text) && Math.abs(other.y - item.y) <= Math.max(item.height, other.height))))
    .sort((a, b) => a.y - b.y)[0];
  if (!caption) return null;
  const belowTop = caption.y + caption.height;
  const below = textItems.filter((item) => item.y >= belowTop - 2 && item.y <= belowTop + maxHeight);
  const above = textItems.filter((item) => item.y + item.height <= caption.y + 2 && item.y + item.height >= caption.y - maxHeight);
  const signatureFor = (items: ExtractedTextItem[]): TableRegionSignature | null => {
    if (items.length < 2) return null;
    const minX = Math.min(...items.map((item) => item.x));
    const maxX = Math.max(...items.map((item) => item.x + item.width));
    const minY = Math.min(...items.map((item) => item.y));
    const maxY = Math.max(...items.map((item) => item.y + item.height));
    const regionGraphics = graphics.filter((item) => item.y + item.height >= minY - 2 && item.y <= maxY + 2 &&
      item.x + item.width >= minX && item.x <= maxX);
    return buildTableRegionSignature(items, regionGraphics);
  };
  const belowSignature = signatureFor(below);
  const aboveSignature = signatureFor(above);
  if (!belowSignature) return aboveSignature;
  if (!aboveSignature) return belowSignature;
  const strength = (signature: TableRegionSignature) =>
    signature.horizontalRules * 2 + signature.verticalRules * 2 + signature.columnX.length + signature.rowSpacing.length;
  return strength(aboveSignature) > strength(belowSignature) ? aboveSignature : belowSignature;
}

export type PdfImagePlacement = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

export function graphicsToExtractionEvidence(
  page: number,
  graphics: PdfGraphicsPrimitive[]
): ExtractionEvidence[] {
  return graphics.map((item) => ({
    source: "pdf-native",
    label: `native-${item.orientation ?? item.kind}-graphics`,
    confidence: item.confidence,
    page,
    bbox: { page, x: item.x, y: item.y, width: item.width, height: item.height },
    reason: "vector geometry evidence; does not relabel text by itself",
  }));
}

export type ExtractedPage = {
  pageNumber: number;
  width: number;
  height: number;
  /** Native PDF page rotation in degrees, preserved for geometry resolvers. */
  rotation?: number;
  textItems: ExtractedTextItem[];
  imagePlacements?: PdfImagePlacement[];
  graphicsPrimitives?: PdfGraphicsPrimitive[];
};

export type PDFExtractionResult = {
  pages: ExtractedPage[];
  metadata: {
    title?: string;
    author?: string;
    pageCount: number;
  };
};

function isTextItem(item: TextItem | TextMarkedContent): item is TextItem {
  return "str" in item;
}

export async function extractPDFContent(
  file: File,
  onProgress?: (page: number, total: number) => void,
  pageNumbers?: number[],
): Promise<PDFExtractionResult> {
  const arrayBuffer = await file.arrayBuffer();
  let pdf: Awaited<ReturnType<typeof openPdfDocument>["promise"]>;
  try {
    pdf = await openPdfDocument(arrayBuffer).promise;
  } catch (error) {
    throw classifyPdfOpenError(error);
  }

  const metadata = await pdf.getMetadata();
  const info = metadata.info as Record<string, unknown> | undefined;

  const pages: ExtractedPage[] = [];

  const requestedPages = pageNumbers?.length
    ? [...new Set(pageNumbers)].filter((pageNum) => pageNum >= 1 && pageNum <= pdf.numPages).sort((a, b) => a - b)
    : Array.from({ length: pdf.numPages }, (_, index) => index + 1);
  for (const pageNum of requestedPages) {
    onProgress?.(pageNum, pdf.numPages);

    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1.0 });
    const textContent = await page.getTextContent();

    const textItems: ExtractedTextItem[] = [];
    const pageTextItems = textContent.items.filter(
      (item): item is TextItem => isTextItem(item) && item.str.trim().length > 0
    );
    const dominantRotation = dominantNativeTextRotation(pageTextItems);

    for (const item of pageTextItems) {
      const tx = item.transform;
      const fontSize = Math.sqrt(tx[0] * tx[0] + tx[1] * tx[1]);
      const geometry = textItemGeometry(
        item,
        viewport,
        typeof page.rotate === "number" ? page.rotate : 0,
        dominantRotation
      );

      textItems.push({
        text: normalizeGlyphText(item.str),
        x: geometry.x,
        y: geometry.y,
        width: geometry.width,
        height: geometry.height,
        fontSize,
        fontName: item.fontName,
        page: pageNum,
        rotation: geometry.rotation,
        visualTop: geometry.visualTop,
      });
    }

    pages.push({
      pageNumber: pageNum,
      width: viewport.width,
      height: viewport.height,
      rotation: typeof page.rotate === "number" ? page.rotate : undefined,
      textItems,
      imagePlacements: collectImagePlacements(await page.getOperatorList(), viewport.height),
      graphicsPrimitives: collectGraphicsPrimitives(await page.getOperatorList(), viewport.height),
    });
  }

  return {
    pages,
    metadata: {
      title: typeof info?.Title === "string" ? info.Title : undefined,
      author: typeof info?.Author === "string" ? info.Author : undefined,
      pageCount: pdf.numPages,
    },
  };
}

const IDENTITY_CTM = [1, 0, 0, 1, 0, 0];

function multiplyCtm(a: number[], b: number[]): number[] {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function applyCtm(ctm: number[], x: number, y: number): [number, number] {
  return [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]];
}

export function collectImagePlacements(
  operatorList: { fnArray: number[]; argsArray: unknown[][] },
  pageHeight: number
): PdfImagePlacement[] {
  const { OPS } = pdfjsLib;
  let ctm = IDENTITY_CTM;
  const stack: number[][] = [];
  const placed: PdfImagePlacement[] = [];

  for (let i = 0; i < operatorList.fnArray.length; i++) {
    const fn = operatorList.fnArray[i];
    const args = operatorList.argsArray[i] ?? [];
    if (fn === OPS.save) {
      stack.push(ctm);
    } else if (fn === OPS.restore) {
      ctm = stack.pop() ?? IDENTITY_CTM;
    } else if (fn === OPS.transform && args.length >= 6) {
      ctm = multiplyCtm(ctm, args as number[]);
    } else if (
      fn === OPS.paintImageXObject ||
      fn === OPS.paintInlineImageXObject ||
      fn === OPS.paintImageXObjectRepeat
    ) {
      const id = String(args[0] ?? "");
      if (!id) continue;
      const corners = [
        applyCtm(ctm, 0, 0),
        applyCtm(ctm, 1, 0),
        applyCtm(ctm, 1, 1),
        applyCtm(ctm, 0, 1),
      ];
      const xs = corners.map((c) => c[0]);
      const ys = corners.map((c) => c[1]);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      placed.push({
        id,
        x: minX,
        y: pageHeight - maxY,
        width: maxX - minX,
        height: maxY - minY,
      });
    }
  }
  return placed;
}


/**
 * Collects simple native ruling candidates without changing text extraction.
 * This is deliberately conservative: only rectangle and line path operators
 * are emitted, and callers must treat them as additional evidence.
 */
export function collectGraphicsPrimitives(
  operatorList: { fnArray: number[]; argsArray: unknown[][] },
  pageHeight: number
): PdfGraphicsPrimitive[] {
  const { OPS } = pdfjsLib;
  let ctm = IDENTITY_CTM;
  const stack: number[][] = [];
  const out: PdfGraphicsPrimitive[] = [];
  let path: Array<[number, number]> = [];
  const addRect = (x: number, y: number, width: number, height: number) => {
    const corners = [
      applyCtm(ctm, x, y), applyCtm(ctm, x + width, y),
      applyCtm(ctm, x + width, y + height), applyCtm(ctm, x, y + height),
    ];
    const xs = corners.map((point) => point[0]);
    const ys = corners.map((point) => point[1]);
    out.push({ kind: "rectangle", x: Math.min(...xs), y: pageHeight - Math.max(...ys),
      width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys), confidence: 0.72 });
  };
  const addLine = (a: [number, number], b: [number, number]) => {
    const start = applyCtm(ctm, a[0], a[1]);
    const end = applyCtm(ctm, b[0], b[1]);
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    if (length < 8) return;
    const minX = Math.min(start[0], end[0]);
    const width = Math.abs(end[0] - start[0]);
    const height = Math.abs(end[1] - start[1]);
    out.push({ kind: "line", orientation: width >= height * 3 ? "horizontal" : height >= width * 3 ? "vertical" : "other",
      x: minX, y: pageHeight - Math.max(start[1], end[1]), width, height, confidence: 0.58 });
  };
  for (let i = 0; i < operatorList.fnArray.length; i++) {
    const fn = operatorList.fnArray[i];
    const args = operatorList.argsArray[i] ?? [];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? IDENTITY_CTM;
    else if (fn === OPS.transform && args.length >= 6) ctm = multiplyCtm(ctm, args as number[]);
    else if (fn === OPS.rectangle && args.length >= 4) addRect(...(args.slice(0, 4) as [number, number, number, number]));
    else if (fn === OPS.moveTo && args.length >= 2) path = [[args[0] as number, args[1] as number]];
    else if (fn === OPS.lineTo && args.length >= 2 && path.length > 0) {
      const next: [number, number] = [args[0] as number, args[1] as number];
      addLine(path[path.length - 1], next); path.push(next);
    } else if (fn === OPS.constructPath && Array.isArray(args[0]) && Array.isArray(args[1])) {
      const pathOps = args[0] as number[];
      const pathArgs = args[1] as number[];
      let offset = 0;
      for (const pathOp of pathOps) {
        if (pathOp === OPS.moveTo || pathOp === OPS.lineTo) {
          if (offset + 1 >= pathArgs.length) break;
          const point: [number, number] = [pathArgs[offset++], pathArgs[offset++]];
          if (pathOp === OPS.moveTo || path.length === 0) path = [point];
          else { addLine(path[path.length - 1], point); path.push(point); }
        } else if (pathOp === OPS.rectangle) {
          if (offset + 3 >= pathArgs.length) break;
          addRect(pathArgs[offset++], pathArgs[offset++], pathArgs[offset++], pathArgs[offset++]);
        } else if (pathOp === OPS.curveTo) offset += 6;
        else if (pathOp === OPS.curveTo2 || pathOp === OPS.curveTo3) offset += 4;
      }
    } else if (fn === OPS.stroke || fn === OPS.closeStroke || fn === OPS.fill || fn === OPS.eoFill || fn === OPS.fillStroke || fn === OPS.closePath || fn === OPS.endPath) path = [];
  }
  return out;
}

type PdfImageObject = {
  width?: number;
  height?: number;
  kind?: number;
  data?: Uint8ClampedArray | Uint8Array;
  bitmap?: CanvasImageSource;
};

function readPdfImageObject(
  page: { objs: { get: (id: string) => unknown }; commonObjs: { get: (id: string) => unknown } },
  id: string
): PdfImageObject | null {
  try {
    const value = (id.startsWith("g_") ? page.commonObjs.get(id) : page.objs.get(id)) as
      | PdfImageObject
      | undefined;
    return value ?? null;
  } catch {
    try {
      return (page.commonObjs.get(id) as PdfImageObject) ?? null;
    } catch {
      return null;
    }
  }
}

function pdfImageToCanvas(img: PdfImageObject): HTMLCanvasElement | null {
  const bitmap = img.bitmap;
  const width = Number(img.width || (bitmap as { width?: number } | undefined)?.width || 0);
  const height = Number(img.height || (bitmap as { height?: number } | undefined)?.height || 0);
  if (!width || !height) return null;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  if (bitmap) {
    ctx.drawImage(bitmap, 0, 0);
    return canvas;
  }
  if (!img.data) return null;

  const imageData = ctx.createImageData(width, height);
  const dest = imageData.data;
  const src = img.data;
  const pixels = width * height;

  if (img.kind === pdfjsLib.ImageKind.RGBA_32BPP || src.length >= pixels * 4) {
    dest.set(src.subarray(0, dest.length));
  } else if (img.kind === pdfjsLib.ImageKind.RGB_24BPP || src.length >= pixels * 3) {
    let si = 0;
    let di = 0;
    for (let p = 0; p < pixels; p++) {
      dest[di++] = src[si++];
      dest[di++] = src[si++];
      dest[di++] = src[si++];
      dest[di++] = 255;
    }
  } else {
    return null;
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

function compositePlacedImages(
  items: { placed: PdfImagePlacement; canvas: HTMLCanvasElement }[]
): string | null {
  if (items.length === 0) return null;

  const unionX = Math.min(...items.map((i) => i.placed.x));
  const unionY = Math.min(...items.map((i) => i.placed.y));
  const unionRight = Math.max(...items.map((i) => i.placed.x + i.placed.width));
  const unionBottom = Math.max(...items.map((i) => i.placed.y + i.placed.height));
  const unionW = Math.max(1, unionRight - unionX);
  const unionH = Math.max(1, unionBottom - unionY);

  const scale = Math.min(
    4,
    Math.max(
      1,
      ...items.map((i) =>
        Math.min(
          i.canvas.width / Math.max(i.placed.width, 1),
          i.canvas.height / Math.max(i.placed.height, 1)
        )
      )
    )
  );

  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(unionW * scale));
  out.height = Math.max(1, Math.round(unionH * scale));
  const ctx = out.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, out.width, out.height);

  for (const item of items) {
    ctx.drawImage(
      item.canvas,
      (item.placed.x - unionX) * scale,
      (item.placed.y - unionY) * scale,
      item.placed.width * scale,
      item.placed.height * scale
    );
  }

  const png = out.toDataURL("image/png");
  if (png.length > 1_800_000) {
    return out.toDataURL("image/jpeg", 0.92);
  }
  return png;
}

export async function extractFigureImages(
  file: File,
  layoutBlocks: LayoutBlock[],
  layouts: PageColumnLayout[],
  onProgress?: (done: number, total: number) => void
): Promise<Map<string, string>> {
  const captions = layoutBlocks.filter(
    (b) => b.role === "figure_caption" || b.role === "table_caption"
  );
  const images = new Map<string, string>();
  if (captions.length === 0 || typeof document === "undefined") {
    return images;
  }

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = openPdfDocument(arrayBuffer);
  const pdf = await loadingTask.promise;
  const byPage = new Map<number, LayoutBlock[]>();
  for (const caption of captions) {
    const list = byPage.get(caption.pageStart) ?? [];
    list.push(caption);
    byPage.set(caption.pageStart, list);
  }

  let done = 0;
  const total = captions.length;
  const deadline = Date.now() + FIGURE_DOCUMENT_OPERATION_TIMEOUT_MS;

  const skipCaptions = (remaining: LayoutBlock[]) => {
    done += remaining.length;
    onProgress?.(done, total);
  };

  try {
    for (const [pageNumber, unsortedPageCaptions] of byPage) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        console.warn(`[figures] document budget exhausted; skipping ${unsortedPageCaptions.length} caption(s) on page ${pageNumber}`);
        skipCaptions(unsortedPageCaptions);
        continue;
      }
      const layout = layouts[pageNumber - 1];
      if (!layout) {
        skipCaptions(unsortedPageCaptions);
        continue;
      }
      // Table crops prevent flattened/narrative-looking cell strings from
      // leaking into the Reader. Do them before optional figure art so a
      // slow vector illustration cannot consume the page render budget.
      const pageCaptions = [...unsortedPageCaptions].sort((a, b) => {
        const aTable = a.role === "table_caption" ? 0 : 1;
        const bTable = b.role === "table_caption" ? 0 : 1;
        return aTable - bTable || a.bbox.y - b.bbox.y;
      });
      const tablePage = pageCaptions.some((caption) => caption.role === "table_caption");
      // Dense pages often contain several figures plus an image-backed table.
      // Table crops are explicitly bounded by `figureImageRect`, so allow the
      // shared page raster in that case even when the page has more captions
      // than the ordinary figure fallback budget. This keeps image-only tables
      // readable without re-enabling expensive whole-page rendering for a
      // figure-only page.
      const allowWholePageRasterFallback =
        pageCaptions.length <= MAX_CAPTIONS_FOR_PAGE_RASTER_FALLBACK ||
        pageCaptions.some((caption) => caption.role === "table_caption");
      const pageOperationTimeoutMs = Math.max(1_000, Math.min(
        tablePage ? TABLE_PAGE_RENDER_TIMEOUT_MS : FIGURE_PAGE_OPERATION_TIMEOUT_MS,
        remainingMs
      ));

      let page: Awaited<ReturnType<typeof pdf.getPage>>;
      let placements: PdfImagePlacement[];
      try {
        page = await withTimeout(
          pdf.getPage(pageNumber),
          pageOperationTimeoutMs,
          `timed out opening figure page ${pageNumber}`
        );
        const viewport = page.getViewport({ scale: 1 });
        const operatorList = await withTimeout(
          page.getOperatorList(),
          pageOperationTimeoutMs,
          `timed out reading figure operators for page ${pageNumber}`
        );
        placements = collectImagePlacements(operatorList, viewport.height);
      } catch (error) {
        console.warn(`[figures] skipping page ${pageNumber}:`, error);
        done += pageCaptions.length;
        onProgress?.(done, total);
        continue;
      }

      // Vector-only figures use this page-render fallback. Tables need more
      // resolution than illustrations because their small glyphs and ruled
      // cells are read at native size in the Reader. Keep the cheaper figure
      // path at 1.25x, but rasterize bounded table crops at 2x.
      const renderScale = tablePage ? 2 : 1.25;
      // Most publisher PDFs expose figure/table pixels as embedded image
      // objects. Decode those directly first; rendering the entire page is a
      // costly fallback for vector-only captions and was the dominant delay
      // on image-heavy papers. Keep the canvas lazy so extraction semantics
      // remain unchanged while the common path avoids full-page rendering.
      let pageCanvas: HTMLCanvasElement | undefined;
      let pageRenderPromise: Promise<HTMLCanvasElement | undefined> | undefined;
      const ensurePageCanvas = async (): Promise<HTMLCanvasElement | undefined> => {
        if (pageCanvas) return pageCanvas;
        if (pageRenderPromise) return pageRenderPromise;
        pageRenderPromise = (async () => {
          const renderViewport = page.getViewport({ scale: renderScale });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(renderViewport.width);
          canvas.height = Math.ceil(renderViewport.height);
          const context = canvas.getContext("2d");
          if (!context) return undefined;
          const renderTask = page.render({
            canvasContext: context,
            viewport: renderViewport,
            annotationMode: pdfjsLib.AnnotationMode.DISABLE,
          });
          await withTimeout(
            renderTask.promise,
            pageOperationTimeoutMs,
            `timed out rendering figure page ${pageNumber}`,
            () => renderTask.cancel()
          );
          pageCanvas = canvas;
          return canvas;
        })();
        return pageRenderPromise;
      };

      const captionRegions = pageCaptions.map((caption) => {
        const crop = figureImageRect(caption, layoutBlocks, layout);
        return {
          crop,
          key: figureLookupKey(caption.text, caption.pageStart),
          region: crop ?? caption.bbox,
        };
      });
      const grouped = assignRectsToRegions(
        placements.filter((img) => img.width >= 36 && img.height >= 36),
        captionRegions.map((item) => ({ id: item.key, rect: item.region }))
      );

      for (const { crop, key } of captionRegions) {
        const matched = grouped.get(key) ?? [];

        const decoded = matched
          .map((placed) => {
            const obj = readPdfImageObject(page, placed.id);
            const canvas = obj ? pdfImageToCanvas(obj) : null;
            return canvas ? { placed, canvas } : null;
          })
          .filter((item): item is { placed: PdfImagePlacement; canvas: HTMLCanvasElement } =>
            Boolean(item)
          );

        const embedded = compositePlacedImages(decoded);
        const caption = pageCaptions.find(
          (candidate) => figureLookupKey(candidate.text, candidate.pageStart) === key
        );
        const isTable = caption?.role === "table_caption";
        // Some publisher PDFs place the table and its caption in one embedded
        // image object. Prefer the geometry-bounded page crop for tables so
        // that caption text cannot be mixed into or clip the table image.
        if (embedded && (!isTable || !crop)) {
          images.set(key, embedded);
          done += 1;
          onProgress?.(done, total);
          continue;
        }

        if (crop && allowWholePageRasterFallback) {
          try {
            const renderedPage = await ensurePageCanvas();
            if (renderedPage) {
              const sx = Math.max(0, Math.floor(crop.x * renderScale));
              const sy = Math.max(0, Math.floor(crop.y * renderScale));
              const sw = Math.min(renderedPage.width - sx, Math.ceil(crop.width * renderScale));
              const sh = Math.min(renderedPage.height - sy, Math.ceil(crop.height * renderScale));
              if (sw >= 8 && sh >= 8) {
                const slice = document.createElement("canvas");
                slice.width = sw;
                slice.height = sh;
                const sliceContext = slice.getContext("2d");
                if (sliceContext) {
                  sliceContext.drawImage(renderedPage, sx, sy, sw, sh, 0, 0, sw, sh);
                  // JPEG compression makes small table text and thin rules
                  // visibly fuzzy. Prefer a lossless table image; fall back
                  // to high-quality JPEG only when the data URL is unusually
                  // large for persistence.
                  const lossless = slice.toDataURL("image/png");
                  images.set(
                    key,
                    lossless.length <= 2_500_000
                      ? lossless
                      : slice.toDataURL("image/jpeg", 0.96)
                  );
                }
              }
            }
          } catch (error) {
            console.warn(`[figures] skipping ${key}:`, error);
          }
        }
        // If bounded rasterization was unavailable, retain the embedded image
        // as a usable fallback rather than dropping the media asset entirely.
        if (embedded && !images.has(key)) {
          images.set(key, embedded);
        }
        done += 1;
        onProgress?.(done, total);
      }
    }
  } finally {
    pdf.cleanup();
    await loadingTask.destroy();
  }

  return images;
}

export async function computeFileHash(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}
