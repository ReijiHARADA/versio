import { useRef } from "react";
import { useToastStore, type StackedToast } from "../../stores/toastStore";
import { useGenie } from "./useGenie";
import styles from "./AppShell.module.css";

const kindClass = (toast: StackedToast) =>
  toast.kind === "error" ? styles.toastError : toast.kind === "info" ? styles.toastInfo : styles.toastOk;

/**
 * Bottom-centre notification stack. The newest toast sits in front; older ones peek out behind it
 * and fan out while the pointer is over the stack (timers pause meanwhile). Clicking a toast behind
 * brings it to the front; clicking the front one sends it to the back. The stack as a whole enters
 * and leaves with the genie motion.
 */
export function ToastStack() {
  const toasts = useToastStore((state) => state.toasts);
  const frontRef = useRef<HTMLDivElement>(null);
  useGenie(frontRef, toasts.length > 0);
  if (toasts.length === 0) return null;
  const { dismissToast, cycleToast, setPaused } = useToastStore.getState();
  return (
    <div
      className={styles.toastStack}
      data-count={toasts.length}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
    >
      {toasts.map((toast, index) => (
        <div
          key={toast.id}
          ref={index === 0 ? frontRef : undefined}
          className={`${styles.toast} ${kindClass(toast)}`}
          style={{ "--toast-index": index, zIndex: toasts.length - index } as React.CSSProperties}
          data-front={index === 0 ? "" : undefined}
          role="status"
          aria-hidden={index > 0 ? true : undefined}
          onClick={() => cycleToast(toast.id)}
        >
          <span className={styles.toastMessage}>{toast.message}</span>
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              className={styles.toastAction}
              onClick={(event) => {
                event.stopPropagation();
                toast.onAction?.();
                dismissToast(toast.id);
              }}
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
