import { useEffect, type RefObject } from "react";
import { setTranslationUiScrollPaused } from "../../../utils/batchBlockUpdates";

/** Defer streaming translation patches while the user is scrolling the body. */
export function useScrollPausesTranslationUi(contentRef: RefObject<HTMLElement | null>, isLoading: boolean) {
  useEffect(() => {
    if (isLoading) return;
    const root = contentRef.current;
    if (!root) return;
    let idleTimer = 0;
    const onScroll = () => {
      setTranslationUiScrollPaused(true);
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        setTranslationUiScrollPaused(false);
      }, 140);
    };
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      root.removeEventListener("scroll", onScroll);
      window.clearTimeout(idleTimer);
      setTranslationUiScrollPaused(false);
    };
  }, [contentRef, isLoading]);
}
