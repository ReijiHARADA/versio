import { useEffect, type RefObject } from "react";
import { useReaderJump } from "../../../stores/readerJumpStore";
import type { ReaderContentHandle } from "../PaperContent";

export function useReaderBlockJump(
  paperId: string | undefined,
  isLoading: boolean,
  paperContentRef: RefObject<ReaderContentHandle | null>
) {
  // A citation link in a note asked to show a block of this paper.
  const jump = useReaderJump((state) => (state.jump?.paperId === paperId ? state.jump : null));
  useEffect(() => {
    if (!jump || isLoading) return;
    let cancelled = false;
    void (async () => {
      await paperContentRef.current?.ensureBlockMounted(jump.blockId);
      // After the reading position restore, which would scroll away again.
      await new Promise((resolve) => window.setTimeout(resolve, 350));
      if (cancelled) return;
      useReaderJump.getState().clearJump(jump.nonce);
      const element = document.getElementById(`block-${jump.blockId}`);
      if (!element) return;
      element.scrollIntoView({ block: "center", behavior: "smooth" });
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const tint = getComputedStyle(document.documentElement).getPropertyValue("--color-accent-light").trim();
        element.animate([{ backgroundColor: tint }, { backgroundColor: "transparent" }], { duration: 1800, easing: "ease-out" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [jump, isLoading, paperContentRef]);
}
