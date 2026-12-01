import type { CanonicalNode } from "../canonical/types";

/** SPIKE: one layout-model region (docling heron), PDF points, top-left origin. */
type ModelRegion = { label: string; score: number; box: number[] };

function modelRegions(): Map<number, ModelRegion[]> | undefined {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  if (!env?.LAYOUT_MODEL_LOCK) return undefined;
  return (globalThis as { __layoutModelRegions?: Map<number, ModelRegion[]> }).__layoutModelRegions;
}

function regionOf(node: CanonicalNode, regions: ModelRegion[]): { index: number; region: ModelRegion } | undefined {
  const box = node.boundingBoxes[0];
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
export function lockToLayoutModel(nodes: CanonicalNode[]): CanonicalNode[] {
  const map = modelRegions();
  if (!map) return nodes;
  const placed = nodes.map((node) => ({ node, hit: regionOf(node, map.get(node.pageStart) ?? []) }));
  const rolesInRegion = new Map<string, Set<string>>();
  for (const { node, hit } of placed) {
    if (!hit) continue;
    const key = `${node.pageStart}:${hit.index}`;
    if (!rolesInRegion.has(key)) rolesInRegion.set(key, new Set());
    rolesInRegion.get(key)!.add(node.role);
  }
  return placed.map(({ node, hit }) => {
    if (!hit) return node;
    const label = hit.region.label;
    const shared = rolesInRegion.get(`${node.pageStart}:${hit.index}`) ?? new Set();
    if ((label === "page_header" || label === "page_footer") && node.role !== "title" && node.role !== "heading") {
      return { ...node, role: "header" };
    }
    if ((node.role === "author" || node.role === "affiliation") && label === "text" && shared.has("paragraph")) {
      return { ...node, role: "paragraph" };
    }
    if (label === "section_header" && (node.role === "paragraph" || node.role === "other") && (node.text ?? "").length <= 120) {
      return { ...node, role: "heading" };
    }
    return node;
  });
}
