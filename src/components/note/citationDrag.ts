import type { NoteCitation } from "../../services/notes/citation";
import { suppressTextSelection } from "../../utils/dragSelection";
import styles from "./citationDrag.module.css";

/**
 * Dragging a passage or figure from a paper into a note, by pointer tracking (WKWebView starts
 * HTML5 drags but often never delivers `drop`). Note editors register as drop targets.
 */
export type CitationDropTarget = {
  element: HTMLElement;
  /** Pointer over the target: show where the citation would land. */
  preview: (x: number, y: number) => void;
  clear: () => void;
  drop: (citation: NoteCitation, x: number, y: number) => void;
};

const targets = new Set<CitationDropTarget>();

export function registerCitationDropTarget(target: CitationDropTarget): () => void {
  targets.add(target);
  return () => {
    targets.delete(target);
  };
}

function targetAt(x: number, y: number): CitationDropTarget | null {
  const hit = document.elementFromPoint(x, y);
  if (!hit) return null;
  for (const target of targets) if (target.element.contains(hit)) return target;
  return null;
}

export const CITATION_DRAG_THRESHOLD = 6;

/** Runs the drag from a pointer that already moved past the threshold, until it is released. */
export function runCitationDrag(citation: NoteCitation, start: { x: number; y: number }): void {
  const releaseSelection = suppressTextSelection();
  const ghost = document.createElement("div");
  ghost.className = styles.ghost;
  ghost.setAttribute("aria-hidden", "true");
  ghost.textContent = citation.text.slice(0, 160);
  const hint = document.createElement("span");
  hint.className = styles.ghostHint;
  hint.textContent = "ノートの上で離すと引用";
  ghost.prepend(hint);
  document.body.appendChild(ghost);
  let current: CitationDropTarget | null = null;

  const place = (x: number, y: number) => {
    ghost.style.transform = `translate(${x + 14}px, ${y + 14}px)`;
    const next = targetAt(x, y);
    if (next !== current) current?.clear();
    current = next;
    current?.preview(x, y);
    ghost.classList.toggle(styles.ghostReady, current != null);
    hint.textContent = current ? "ここに引用" : "ノートの上で離すと引用";
  };
  const finish = (drop: { x: number; y: number } | null) => {
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("dragstart", blockNative, true);
    ghost.remove();
    current?.clear();
    releaseSelection();
    if (drop && current) current.drop(citation, drop.x, drop.y);
  };
  const onMove = (event: PointerEvent) => place(event.clientX, event.clientY);
  const onUp = (event: PointerEvent) => finish({ x: event.clientX, y: event.clientY });
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") finish(null);
  };
  const blockNative = (event: DragEvent) => event.preventDefault();
  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("dragstart", blockNative, true);
  place(start.x, start.y);
}
