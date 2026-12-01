import type { CanonicalNode } from "../canonical/types";

/** SPIKE: one layout-model region (docling heron), PDF points, top-left origin. */
type ModelRegion = { label: string; score: number; box: number[] };

function modelRegions(): Map<number, ModelRegion[]> | undefined {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  if (!env?.LAYOUT_MODEL_LOCK) return undefined;
  return (globalThis as { __layoutModelRegions?: Map<number, ModelRegion[]> }).__layoutModelRegions;
}

function regionOf(node: CanonicalNode, regions: ModelRegion[]): { index: number; region: ModelRegion } | undefined {
  const box = node.overlayBoundingBoxes?.[0] ?? node.boundingBoxes[0];
  if (!box) return undefined;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  let best: { index: number; region: ModelRegion; area: number } | undefined;
  for (const [index, region] of regions.entries()) {
    if (region.score < 0.5) continue;
    const [x0, y0, x1, y1] = region.box;
    if (cx < x0 - 2 || cx > x1 + 2 || cy < y0 - 5 || cy > y1 + 5) continue;
    const area = (x1 - x0) * (y1 - y0);
    if (!best || area < best.area) best = { index, region, area };
  }
  return best;
}

/**
 * The resolver re-decides roles in many places (a side stamp revived as abstract text, a reference-format line
 * read as an author row). Where the page-image model is decisive, its call stands.
 */
export function lockToLayoutModel(input: CanonicalNode[]): CanonicalNode[] {
  const map = modelRegions();
  if (!map) return input;
  const nodes = mergeWrappedHeadings(input.flatMap(splitCapsByline).map(stripSideStamp), map);
  const placed = nodes.map((node) => ({ node, hit: regionOf(node, map.get(node.pageStart) ?? []) }));
  const rolesInRegion = new Map<string, Set<string>>();
  for (const { node, hit } of placed) {
    if (!hit) continue;
    const key = `${node.pageStart}:${hit.index}`;
    if (!rolesInRegion.has(key)) rolesInRegion.set(key, new Set());
    rolesInRegion.get(key)!.add(node.role);
  }
  // Body text and other figures' captions bound a figure; its own panel labels (`(a) How many …`) do not.
  const headingAbove = (node: CanonicalNode) => nodes.some((other) => other.role === "heading" && other.pageStart === node.pageStart &&
    (other.boundingBoxes[0]?.y ?? Infinity) < (node.boundingBoxes[0]?.y ?? 0) &&
    Math.abs((other.boundingBoxes[0]?.x ?? 0) - (node.boundingBoxes[0]?.x ?? 0)) < 40);
  const textNodes = nodes.filter((node) => (node.role === "paragraph" || node.role === "heading" || node.role === "caption") &&
    !/^\s*\([a-z]\)\s/.test(node.text ?? ""));
  return placed.map(({ node, hit }) => {
    if (node.role === "figure") {
      const box = figureBox(node, map.get(node.pageStart) ?? [], textNodes);
      if (box) return { ...node, boundingBoxes: [box] };
    }
    // A bare panel label (`(a)`) is figure text.
    if (node.role === "paragraph" && /^\s*\([a-z]\)\s*$/.test(node.text ?? "")) return asFigureText(node);
    if (!hit) return node;
    const label = hit.region.label;
    // Axis titles and labels inside a vector figure are figure text, not body paragraphs.
    if (label === "picture" && (node.role === "paragraph" || node.role === "copyright" || node.role === "heading") &&
      (node.text ?? "").length <= 200 && !/^(?:fig(?:ure)?\.?|table)\s*\d/i.test(node.text ?? "")) return asFigureText(node);
    const shared = rolesInRegion.get(`${node.pageStart}:${hit.index}`) ?? new Set();
    // A title's wrapped last line (`Tactile Maps`) read as a byline row.
    if (label === "title" && (node.role === "author" || node.role === "affiliation" || node.role === "other")) return { ...node, role: "title" };
    // Only a node that lies wholly in the page margin is chrome (not an abstract that merely starts beside the stamp).
    const allInMargin = node.boundingBoxes.every((box) => regionOf({ ...node, boundingBoxes: [box], overlayBoundingBoxes: undefined }, map.get(node.pageStart) ?? [])?.region.label === label);
    if ((label === "page_header" || label === "page_footer") && allInMargin && node.role !== "title" && node.role !== "heading" && node.role !== "footnote") {
      return { ...node, role: "header" };
    }
    // Below a heading (`ACM Reference Format:` after `KEYWORDS`), a text block that also holds paragraphs is no byline.
    if ((node.role === "author" || node.role === "affiliation") && label === "text" && shared.has("paragraph") &&
      headingAbove(node)) {
      return { ...node, role: "paragraph" };
    }
    if (label === "section_header" && (node.role === "paragraph" || node.role === "other") && (node.text ?? "").length <= 120 &&
      /^(?:\d+(?:\.\d+)*\.?|[A-Z]\.?|[IVX]+\.)\s+\S/.test((node.text ?? "").trim())) {
      return { ...node, role: "heading" };
    }
    return node;
  });
}

type Rect = { x0: number; y0: number; x1: number; y1: number };
const overlapX = (a: Rect, b: Rect) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0;

/**
 * A vector figure's crop: the model's picture boxes that meet the resolver's figure box, grown by stacked panels
 * (`(a)` above `(b)`) with no body text between them.
 */
function figureBox(node: CanonicalNode, regions: ModelRegion[], textNodes: CanonicalNode[]): CanonicalNode["boundingBoxes"][number] | undefined {
  const own = node.boundingBoxes[0];
  if (!own) return undefined;
  const target: Rect = { x0: own.x, y0: own.y - 4, x1: own.x + own.width, y1: own.y + own.height + 4 };
  const pictures = regions.filter((r) => r.label === "picture" && r.score >= 0.5).map((r) => ({ x0: r.box[0], y0: r.box[1], x1: r.box[2], y1: r.box[3] }));
  const meets = (a: Rect, b: Rect) => overlapX(a, b) && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > -2;
  const picked = pictures.filter((p) => meets(p, target));
  if (picked.length === 0) return undefined;
  const union = (rs: Rect[]): Rect => ({ x0: Math.min(...rs.map((r) => r.x0)), y0: Math.min(...rs.map((r) => r.y0)), x1: Math.max(...rs.map((r) => r.x1)), y1: Math.max(...rs.map((r) => r.y1)) });
  let box = union(picked);
  const textBetween = (a: Rect, b: Rect) => textNodes.some((t) => t.pageStart === node.pageStart && t.boundingBoxes.some((tb) => {
    const r = { x0: tb.x, y0: tb.y, x1: tb.x + tb.width, y1: tb.y + tb.height };
    const top = Math.min(a.y1, b.y1), bottom = Math.max(a.y0, b.y0);
    return overlapX(r, union([a, b])) && r.y0 >= top - 1 && r.y1 <= bottom + 1;
  }));
  for (let grown = true; grown;) {
    grown = false;
    for (const p of pictures) {
      if (p.x0 >= box.x0 && p.x1 <= box.x1 && p.y0 >= box.y0 && p.y1 <= box.y1) continue;
      const gap = Math.max(p.y0 - box.y1, box.y0 - p.y1);
      if (overlapX(p, box) && gap < 90 && !textBetween(p, box)) { box = union([box, p]); grown = true; }
    }
  }
  return { ...own, x: box.x0, y: box.y0, width: box.x1 - box.x0, height: box.y1 - box.y0 };
}

/** Text painted inside a figure: projection keeps it out of the reader (`vector-figure-label-cluster`). */
function asFigureText(node: CanonicalNode): CanonicalNode {
  return { ...node, role: "other", evidence: [...node.evidence, { source: "geometry", label: "vector-figure-label-cluster", confidence: 0.9, reason: "inside a layout-model picture region" }] };
}

const titleCase = (name: string) => name.toLowerCase().replace(/(^|[\s\-'.])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());

/**
 * ACM journal bylines put each author on a row of its own: `CHENCHEN MAO, Lehigh University, United States`.
 * The row is an author name in capitals followed by that author's affiliation.
 */
function splitCapsByline(node: CanonicalNode): CanonicalNode[] {
  if (node.pageStart !== 1 || (node.role !== "affiliation" && node.role !== "author")) return [node];
  const match = (node.text ?? "").trim().match(/^((?:\p{Lu}[\p{Lu}.'\-]*\s+){1,4}\p{Lu}[\p{Lu}'\-]+),\s+(.{4,})$/u);
  if (!match) return [node];
  return [
    { ...node, role: "author", text: titleCase(match[1]) },
    { ...node, id: `${node.id}-aff`, role: "affiliation", text: match[2] },
  ];
}

/**
 * A heading wrapped onto a second line (`2.2 Exploratory Task Execution and Interaction` / `Behavior`) is one
 * section header in the page image: join the nodes that share one model section_header region.
 */
function mergeWrappedHeadings(nodes: CanonicalNode[], map: Map<number, ModelRegion[]>): CanonicalNode[] {
  const out: CanonicalNode[] = [];
  let open: { node: CanonicalNode; key: string } | undefined;
  for (const node of nodes) {
    const hit = regionOf(node, map.get(node.pageStart) ?? []);
    const key = hit && hit.region.label === "section_header" ? `${node.pageStart}:${hit.index}` : "";
    const prev = out[out.length - 1];
    const pb = prev?.boundingBoxes.at(-1), nb = node.boundingBoxes[0];
    // (or, when the model is unsure, an unnumbered short heading right under a numbered one in the same column)
    const wrappedUnder = !!prev && prev.role === "heading" && node.role === "heading" && prev.pageStart === node.pageStart &&
      !!pb && !!nb && /^\d+(?:\.\d+)*\.?\s/.test((prev.text ?? "").trim()) && !/^\d/.test((node.text ?? "").trim()) &&
      (node.text ?? "").trim().split(/\s+/).length <= 6 && nb.y - (pb.y + pb.height) < pb.height * 0.8 && nb.y >= pb.y &&
      nb.x >= pb.x - 2 && nb.x <= pb.x + pb.width;
    if (((open && key && key === open.key) || wrappedUnder) && (node.role === "heading" || node.role === "paragraph" || node.role === "other") &&
      (node.text ?? "").length <= 120) {
      if (!open) open = { node: prev, key };
      const merged: CanonicalNode = {
        ...open.node,
        role: "heading",
        text: `${(open.node.text ?? "").trim()} ${(node.text ?? "").trim()}`,
        boundingBoxes: [...open.node.boundingBoxes, ...node.boundingBoxes],
      };
      out[out.length - 1] = merged;
      open = { node: merged, key };
      continue;
    }
    out.push(node);
    open = key && node.role === "heading" ? { node, key } : undefined;
  }
  return out;
}

/** The arXiv side stamp (`arXiv:2608.17297v1 [cs.HC] 18 Aug 2026`) glued in front of the text beside it. */
function stripSideStamp(node: CanonicalNode): CanonicalNode {
  const text = node.text ?? "";
  const match = text.match(/^arXiv:\d{4}\.\d{4,5}(?:v\d+)?\s+\[[^\]]+\]\s+\d{1,2}\s+\p{L}{3,9}\s+\d{4}\s+(?=\S)/u);
  if (!match) return node;
  const boxes = node.boundingBoxes.length > 1 && node.boundingBoxes[0].height > node.boundingBoxes[0].width * 4 ? node.boundingBoxes.slice(1) : node.boundingBoxes;
  return { ...node, text: text.slice(match[0].length), boundingBoxes: boxes, overlayBoundingBoxes: node.overlayBoundingBoxes && boxes !== node.boundingBoxes ? node.overlayBoundingBoxes.slice(1) : node.overlayBoundingBoxes };
}
