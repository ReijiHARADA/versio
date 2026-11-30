import { useEffect, useState, type RefObject } from "react";
import styles from "./SelectionHighlightOverlay.module.css";

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Same-line text rects closer than this (px) are drawn as one box. */
const MERGE_GAP = 2;

function isEditable(node: Node | null): boolean {
  const el = node instanceof Element ? node : node?.parentElement;
  return !!el?.closest("textarea, input, [contenteditable='true'], [contenteditable='']");
}

function textRects(range: Range): DOMRect[] {
  const root = range.commonAncestorContainer;
  const rects: DOMRect[] = [];
  const add = (node: Text) => {
    const r = document.createRange();
    r.selectNodeContents(node);
    if (node === range.startContainer) r.setStart(node, range.startOffset);
    if (node === range.endContainer) r.setEnd(node, range.endOffset);
    for (const rect of r.getClientRects()) {
      if (rect.width > 0.5 && rect.height > 0) rects.push(rect);
    }
  };
  if (root.nodeType === Node.TEXT_NODE) {
    add(root as Text);
    return rects;
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (range.intersectsNode(n) && (n.textContent ?? "").trim() !== "") add(n as Text);
  }
  return rects;
}

function mergeLines(rects: DOMRect[]): DOMRect[] {
  const sorted = [...rects].sort((a, b) => a.top - b.top || a.left - b.left);
  const out: DOMRect[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    const sameLine =
      last && Math.abs(last.top + last.height / 2 - (r.top + r.height / 2)) < Math.min(last.height, r.height) / 2;
    if (last && sameLine && r.left <= last.right + MERGE_GAP) {
      const top = Math.min(last.top, r.top);
      const bottom = Math.max(last.bottom, r.bottom);
      const right = Math.max(last.right, r.right);
      out[out.length - 1] = new DOMRect(last.left, top, right - last.left, bottom - top);
    } else {
      out.push(r);
    }
  }
  return out;
}

/**
 * Paints the live text selection in the reader as the same rounded per-line boxes as the memo
 * draft highlight (`.draftMark`), so the highlight does not change shape when the drag ends.
 * The native selection is kept but made transparent in `.content` (ReaderScreen.module.css).
 */
export function SelectionHighlightOverlay({ containerRef }: { containerRef: RefObject<HTMLElement | null> }) {
  const [boxes, setBoxes] = useState<Box[]>([]);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const container = containerRef.current;
      const sel = window.getSelection();
      if (!container || !sel || sel.rangeCount === 0 || sel.isCollapsed) {
        setBoxes((prev) => (prev.length ? [] : prev));
        return;
      }
      const range = sel.getRangeAt(0);
      if (!container.contains(range.commonAncestorContainer) || isEditable(range.commonAncestorContainer)) {
        setBoxes((prev) => (prev.length ? [] : prev));
        return;
      }
      const origin = container.getBoundingClientRect();
      const dx = container.scrollLeft - origin.left;
      const dy = container.scrollTop - origin.top;
      setBoxes(
        mergeLines(textRects(range)).map((r) => ({
          left: r.left + dx,
          top: r.top + dy,
          width: r.width,
          height: r.height,
        }))
      );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    document.addEventListener("selectionchange", schedule);
    window.addEventListener("resize", schedule);
    return () => {
      document.removeEventListener("selectionchange", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [containerRef]);

  if (boxes.length === 0) return null;
  return (
    <div className={styles.layer} aria-hidden="true">
      {boxes.map((b, i) => (
        <div
          key={i}
          className={styles.box}
          style={{ left: b.left, top: b.top, width: b.width, height: b.height }}
        />
      ))}
    </div>
  );
}
