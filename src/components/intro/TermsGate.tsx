import { useState } from "react";
import { hasAcceptedTerms, markTermsAccepted } from "../../data/termsOfUse";
import { hasSeenIntro } from "./introSeen";
import { TermsScreen } from "./TermsScreen";
import styles from "./IntroOverlay.module.css";

/** Users past the intro who have not accepted the current terms (existing users, or terms that
 *  changed) see the consent step on launch. New users get it inside the intro instead. */
export function TermsGate() {
  const [open, setOpen] = useState(() => !navigator.webdriver && hasSeenIntro() && !hasAcceptedTerms());
  if (!open) return null;
  return (
    <div className={styles.overlay} role="dialog" aria-label="利用規約" data-tauri-drag-region>
      <TermsScreen
        onAccept={() => {
          markTermsAccepted();
          setOpen(false);
        }}
      />
    </div>
  );
}
