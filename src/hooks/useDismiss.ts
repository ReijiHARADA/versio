import { useEffect, useRef, type RefObject } from "react";

export interface DismissOptions {
  /** Listen only while the popover / menu is open. */
  enabled: boolean;
  onDismiss: () => void;
  /** A pointerdown inside this element keeps it open. */
  insideRef?: RefObject<Element | null>;
  /** A pointerdown on an element matching one of these selectors (or inside one) keeps it open. */
  ignoreSelectors?: readonly string[];
  /** Listen to pointerdown in the capture phase (fires before handlers that stop propagation). */
  capture?: boolean;
  /** Call `preventDefault` on the Escape keydown. */
  preventEscapeDefault?: boolean;
  /** Also dismiss on window resize (fixed-position menus that would drift). */
  closeOnResize?: boolean;
  /** Also dismiss on scroll: `"window"` listens to every scroll (capture), or pass the scroll container. */
  closeOnScroll?: "window" | (() => EventTarget | null | undefined);
}

/** Outside pointerdown + Escape (+ optional resize / scroll) dismissal shared by popovers and menus. */
export function useDismiss({
  enabled,
  onDismiss,
  insideRef,
  ignoreSelectors,
  capture = false,
  preventEscapeDefault = false,
  closeOnResize = false,
  closeOnScroll,
}: DismissOptions): void {
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const closeOnScrollRef = useRef(closeOnScroll);
  closeOnScrollRef.current = closeOnScroll;
  const ignoreKey = ignoreSelectors?.join(",") ?? "";
  const scrollMode = closeOnScroll === "window" ? "window" : closeOnScroll ? "element" : null;

  useEffect(() => {
    if (!enabled) return;
    const dismiss = () => onDismissRef.current();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target && insideRef?.current?.contains(target)) return;
      if (ignoreKey && target?.closest?.(ignoreKey)) return;
      dismiss();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (preventEscapeDefault) event.preventDefault();
      dismiss();
    };
    const scrollSource = closeOnScrollRef.current;
    const scrollTarget =
      scrollMode === "window" ? window : typeof scrollSource === "function" ? scrollSource() : null;
    const scrollOptions = scrollMode === "window" ? true : { passive: true };

    window.addEventListener("pointerdown", onPointerDown, capture);
    window.addEventListener("keydown", onKeyDown);
    if (closeOnResize) window.addEventListener("resize", dismiss);
    scrollTarget?.addEventListener("scroll", dismiss, scrollOptions);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, capture);
      window.removeEventListener("keydown", onKeyDown);
      if (closeOnResize) window.removeEventListener("resize", dismiss);
      scrollTarget?.removeEventListener("scroll", dismiss, scrollOptions === true);
    };
  }, [enabled, insideRef, ignoreKey, capture, preventEscapeDefault, closeOnResize, scrollMode]);
}
