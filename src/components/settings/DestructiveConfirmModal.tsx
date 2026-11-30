import { useEffect, useId } from "react";
import { createPortal } from "react-dom";
import modalStyles from "../project/ProjectModal.module.css";
import styles from "./SettingsScreen.module.css";
import { useMotionState } from "../ui/Presence";
import motion from "../../styles/motion.module.css";

/**
 * Confirmation for an irreversible settings action (reset, restore).
 * UI_INTERACTION_PRINCIPLES: irreversible destructive operations use a Modal,
 * so the settings row itself keeps its label, description, and single button.
 */
export function DestructiveConfirmModal({
  title,
  message,
  confirmLabel,
  busyLabel,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  busyLabel: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const motionState = useMotionState();
  const titleId = useId();
  const messageId = useId();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  return createPortal(
    <div
      className={`${modalStyles.overlay} ${motion.overlay}`}
      data-motion={motionState}
      onClick={() => {
        if (!busy) onCancel();
      }}
      role="presentation"
    >
      <div
        className={`${modalStyles.modal} ${motion.sheet}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        onClick={(event) => event.stopPropagation()}
      >
        <header className={modalStyles.header}>
          <h2 id={titleId} className={modalStyles.title}>{title}</h2>
        </header>
        <div className={modalStyles.form}>
          <p id={messageId} className={styles.confirmText}>{message}</p>
          <div className={modalStyles.actions}>
            <button
              type="button"
              className={modalStyles.secondary}
              disabled={busy}
              onClick={onCancel}
              autoFocus
            >
              キャンセル
            </button>
            <button
              type="button"
              className={styles.dangerButton}
              disabled={busy}
              onClick={onConfirm}
            >
              {busy ? busyLabel : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
