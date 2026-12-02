import { useEffect, useRef, type RefObject } from "react";

/**
 * How a floating surface closes. Every kind closes on Escape (default prevented) and on a pointerdown outside.
 * - `menu`: a list of actions (paper / sort / tag / note / folder menus). Like a native menu it also closes
 *   when the window resizes or anything scrolls, so it never drifts away from what it was opened on.
 * - `popover`: reader popovers tied to text (info, memo). They follow their anchor as the body scrolls.
 * - `select`: the settings dropdown. Closes only on Escape and outside clicks.
 */
export type DismissKind = "menu" | "popover" | "select";

export interface DismissOptions {
  kind: DismissKind;
  /** Listen only while the surface is open. */
  enabled: boolean;
  onDismiss: () => void;
  /** A pointerdown (or a scroll) inside this element keeps it open. */
  insideRef?: RefObject<Element | null>;
  /** A pointerdown on an element matching one of these selectors (or inside one) keeps it open. */
  ignoreSelectors?: readonly string[];
}

/** Outside pointerdown + Escape dismissal shared by menus, popovers and the settings select. */
export function useDismiss({ kind, enabled, onDismiss, insideRef, ignoreSelectors }: DismissOptions): void {
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const ignoreKey = ignoreSelectors?.join(",") ?? "";

  useEffect(() => {
    if (!enabled) return;
    const dismiss = () => onDismissRef.current();
    const isInside = (target: EventTarget | null) =>
      target instanceof Node && Boolean(insideRef?.current?.contains(target));
    const onPointerDown = (event: PointerEvent) => {
      if (isInside(event.target)) return;
      if (ignoreKey && (event.target as Element | null)?.closest?.(ignoreKey)) return;
      dismiss();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      dismiss();
    };
    const onScroll = (event: Event) => {
      // A menu's own scrolling list (e.g. the workspace picker) must not close it.
      if (!isInside(event.target)) dismiss();
    };
    const isMenu = kind === "menu";

    // Menus listen in the capture phase so a handler that stops propagation cannot keep them open.
    window.addEventListener("pointerdown", onPointerDown, isMenu);
    window.addEventListener("keydown", onKeyDown);
    if (isMenu) {
      window.addEventListener("resize", dismiss);
      window.addEventListener("scroll", onScroll, true);
    }
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, isMenu);
      window.removeEventListener("keydown", onKeyDown);
      if (isMenu) {
        window.removeEventListener("resize", dismiss);
        window.removeEventListener("scroll", onScroll, true);
      }
    };
  }, [kind, enabled, insideRef, ignoreKey]);
}
