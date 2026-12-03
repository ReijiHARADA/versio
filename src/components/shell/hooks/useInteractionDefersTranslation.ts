import { useEffect, type RefObject } from "react";
import { setTranslationUiDeferReason } from "../../../utils/batchBlockUpdates";

/**
 * Defer streaming translation React patches while the user works inside `ref`
 * so sidebar open / folder create stay responsive during PLaMo translation.
 */
export function useInteractionDefersTranslation(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let idleTimer = 0;
    const deferUi = () => {
      setTranslationUiDeferReason("shell", true);
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        setTranslationUiDeferReason("shell", false);
      }, 220);
    };
    el.addEventListener("pointerdown", deferUi);
    el.addEventListener("keydown", deferUi);
    return () => {
      el.removeEventListener("pointerdown", deferUi);
      el.removeEventListener("keydown", deferUi);
      window.clearTimeout(idleTimer);
      setTranslationUiDeferReason("shell", false);
    };
  }, [ref]);
}
