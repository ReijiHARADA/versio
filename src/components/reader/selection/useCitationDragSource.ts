import { useEffect, useRef, type RefObject } from "react";
import type { NoteCitation } from "../../../services/notes/citation";
import { CITATION_DRAG_THRESHOLD, runCitationDrag } from "../../note/citationDrag";

/** What was grabbed in the Reader; the screen turns it into a citation with the paper's metadata. */
export type CitationGrab =
  | { kind: "text"; blockId: string; text: string; fromTranslation: boolean }
  | { kind: "figure"; blockId: string };

function blockIdOf(node: Node | null): string | null {
  const el = node instanceof Element ? node : node?.parentElement;
  const block = el?.closest<HTMLElement>("[id^='block-']");
  return block ? block.id.slice("block-".length) : null;
}

function pointInSelection(x: number, y: number): Range | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  for (const rect of range.getClientRects()) {
    if (x >= rect.left - 2 && x <= rect.right + 2 && y >= rect.top - 2 && y <= rect.bottom + 2) return range;
  }
  return null;
}

/** The memo draft that replaced the native selection (selecting text opens the memo composer). */
export type CitationDraft = { blockId: string; text: string };

function grabAt(
  target: EventTarget | null,
  x: number,
  y: number,
  draft: CitationDraft | null
): CitationGrab | null {
  const element = target instanceof Element ? target : null;
  // The picture itself wins over a selection that happens to span it; caption and table text keep their text drag.
  const figure = element?.closest("figure") ?? null;
  if (figure && element?.tagName === "IMG") {
    const blockId = blockIdOf(figure);
    if (blockId) return { kind: "figure", blockId };
  }
  if (draft && element?.closest("[data-draft-highlight]") && blockIdOf(element) === draft.blockId) {
    const text = draft.text.trim();
    // The memo composer only opens for selections in the translation.
    if (text) return { kind: "text", blockId: draft.blockId, text, fromTranslation: true };
  }
  const range = pointInSelection(x, y);
  if (range) {
    const blockId = blockIdOf(range.startContainer);
    const text = range.toString().trim();
    if (blockId && text) {
      const role = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)?.closest(
        "[data-text-role]"
      );
      return { kind: "text", blockId, text, fromTranslation: role?.getAttribute("data-text-role") === "translation" };
    }
  }
  const blockId = figure ? blockIdOf(figure) : null;
  return blockId ? { kind: "figure", blockId } : null;
}

/**
 * Lets the user drag selected text or a figure / table out of the Reader into an open note.
 * Pressing inside the selection, on the memo draft highlight, or on a figure and moving past the
 * threshold starts the drag;
 * a plain click keeps its usual meaning.
 */
export function useCitationDragSource(
  contentRef: RefObject<HTMLElement | null>,
  toCitation: (grab: CitationGrab) => NoteCitation | null,
  enabled: boolean,
  draft: CitationDraft | null = null
): void {
  const toCitationRef = useRef(toCitation);
  toCitationRef.current = toCitation;
  const draftRef = useRef(draft);
  draftRef.current = draft;

  useEffect(() => {
    const root = contentRef.current;
    if (!root || !enabled) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || event.pointerType === "touch") return;
      const grab = grabAt(event.target, event.clientX, event.clientY, draftRef.current);
      if (!grab) return;
      const start = { x: event.clientX, y: event.clientY };
      const blockNative = (e: DragEvent) => e.preventDefault();
      const cleanup = () => {
        window.removeEventListener("pointermove", onMove, true);
        window.removeEventListener("pointerup", cleanup, true);
        window.removeEventListener("pointercancel", cleanup, true);
        root.removeEventListener("dragstart", blockNative, true);
      };
      const onMove = (e: PointerEvent) => {
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < CITATION_DRAG_THRESHOLD) return;
        cleanup();
        const citation = toCitationRef.current(grab);
        if (citation) runCitationDrag(citation, { x: e.clientX, y: e.clientY });
      };
      window.addEventListener("pointermove", onMove, true);
      window.addEventListener("pointerup", cleanup, true);
      window.addEventListener("pointercancel", cleanup, true);
      // The browser would start its own drag of the selection / image; the pointer drag replaces it.
      root.addEventListener("dragstart", blockNative, true);
    };
    root.addEventListener("pointerdown", onPointerDown);
    return () => root.removeEventListener("pointerdown", onPointerDown);
  }, [contentRef, enabled]);
}
