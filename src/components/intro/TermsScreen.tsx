import { useEffect, useRef, useState } from "react";
import { DocumentTextIcon as TermsIcon } from "@solar-icons/react/linear";
import { TERMS_SECTIONS, TERMS_TITLE } from "../../data/termsOfUse";
import { isTauriApp } from "../../utils/serverReady";
import setup from "./PlamoSetupScreen.module.css";
import styles from "./TermsScreen.module.css";

/** The terms text (also shown read-only from Settings). */
export function TermsText() {
  return (
    <div className={styles.text}>
      {TERMS_SECTIONS.map((section) => (
        <section key={section.heading}>
          <h2 className={styles.heading}>{section.heading}</h2>
          {section.body.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </section>
      ))}
    </div>
  );
}

/** Full-window consent step: before first use, and again when the terms change. */
export function TermsScreen({ onAccept }: { onAccept: () => void }) {
  const primary = useRef<HTMLButtonElement>(null);
  const [declined, setDeclined] = useState(false);
  useEffect(() => primary.current?.focus(), []);

  const decline = () => {
    if (isTauriApp()) {
      void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => getCurrentWindow().close());
      return;
    }
    setDeclined(true);
  };

  return (
    <section className={setup.screen} aria-labelledby="terms-title" data-tauri-drag-region>
      <div className={`${setup.column} ${styles.column}`}>
        <div className={setup.tile} aria-hidden>
          <TermsIcon size={26} strokeWidth={1.75} />
        </div>
        <h1 id="terms-title" className={setup.title}>
          {TERMS_TITLE}
        </h1>
        <p className={setup.lead}>Versio を使い始める前に、利用規約をお読みください。</p>
        <div className={styles.box} tabIndex={0} aria-label="利用規約の全文">
          <TermsText />
        </div>
        {declined && <p className={styles.declined}>同意いただけない場合は、このウインドウを閉じてください。</p>}
        <div className={setup.actions}>
          <button type="button" className={setup.secondary} onClick={decline}>
            同意しない
          </button>
          <button ref={primary} type="button" className={setup.primary} onClick={onAccept}>
            同意して始める
          </button>
        </div>
      </div>
    </section>
  );
}
