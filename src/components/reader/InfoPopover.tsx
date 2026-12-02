import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  clampPopoverPosition,
  type AnchorBox,
} from "./memo/popoverPosition";
import styles from "./InfoPopover.module.css";
import { useMotionState } from "../ui/Presence";
import motion from "../../styles/motion.module.css";
import { useDismiss } from "../../hooks/useDismiss";

type InfoPopoverProps = {
  anchor: AnchorBox;
  title: string;
  children: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
};

/** Clicks on these open or belong to the popover, so they do not dismiss it. */
const INFO_POPOVER_KEEP_OPEN = [
  "[data-info-popover]",
  "[data-citation-trigger]",
  "[data-glossary-term]",
  "[data-confidence-trigger]",
];

/** Lightweight fixed popover shared by citation / glossary / confidence previews. */
export function InfoPopover({
  anchor,
  title,
  children,
  onClose,
  footer,
}: InfoPopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const motionState = useMotionState();
  const [size, setSize] = useState({ width: 320, height: 160 });
  const previousFocus = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const el = panelRef.current;
    if (!el) return;
    const update = () => setSize({ width: el.offsetWidth, height: el.offsetHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.focus();
    return () => {
      observer.disconnect();
      previousFocus.current?.focus?.();
    };
  }, []);

  useDismiss({
    enabled: true,
    onDismiss: onClose,
    ignoreSelectors: INFO_POPOVER_KEEP_OPEN,
    preventEscapeDefault: true,
  });

  // Follow the trigger as the reader scrolls instead of staying pinned to the viewport.
  const [shift, setShift] = useState({ x: 0, y: 0 });
  useEffect(() => {
    const element = anchor.element;
    if (!element) return;
    const onScroll = () => {
      const rect = element.getBoundingClientRect();
      setShift({ x: rect.left - anchor.left, y: rect.top - anchor.top });
    };
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", onScroll, { capture: true });
  }, [anchor]);

  const placement = clampPopoverPosition(anchor, size);

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      aria-label={title}
      tabIndex={-1}
      data-info-popover="true"
      className={`${styles.popover} ${motion.popover}`}
      data-motion={motionState}
      style={{ top: placement.top + shift.y, left: placement.left + shift.x }}
    >
      <div className={styles.header}>
        <h3 className={styles.title}>{title}</h3>
        <button
          type="button"
          className={styles.close}
          aria-label="閉じる"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <div className={styles.body}>{children}</div>
      {footer ? <div className={styles.footer}>{footer}</div> : null}
    </div>,
    document.body
  );
}

