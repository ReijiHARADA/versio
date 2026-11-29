import { useMemo, useState } from "react";
import type { BibliographicIdentifier } from "../../../services/bibliography/identifiers";
import { guessReferenceTitle } from "../../../services/bibliography/referenceMatch";
import { openExternalUrl } from "../../../services/openExternalUrl";
import { importFirstAvailable } from "../../../services/import/importByIdentifier";
import { findPaperByIdentifiers } from "../../../services/import/referenceIdentifier";
import { useLibraryCache } from "../../../stores/libraryCache";
import { showToast } from "../../../stores/toastStore";

const inFlight = new Set<string>();
const keyOf = (identifiers: BibliographicIdentifier[]) =>
  identifiers.map((item) => `${item.kind}:${item.id.toLowerCase()}`).join("|");

/** Download and import a cited work; errors surface as a toast. */
function importCitedWork(identifiers: BibliographicIdentifier[], onSettled?: () => void) {
  const key = keyOf(identifiers);
  if (inFlight.has(key)) return;
  inFlight.add(key);
  showToast({ kind: "info", message: "引用文献の PDF を取得しています…" });
  importFirstAvailable(identifiers)
    .catch((cause) => {
      const message = cause instanceof Error ? cause.message : String(cause);
      showToast({ kind: "error", message: `論文を追加できませんでした: ${message}` });
    })
    .finally(() => {
      inFlight.delete(key);
      onSettled?.();
    });
}

function openPaper(paperId: string) {
  // HashRouter: works from any render tree (also markup tests without a Router).
  window.location.hash = `#/reader/${paperId}`;
}

/**
 * 「ライブラリに追加」 for a cited reference with an arXiv id / DOI,
 * 「ライブラリで開く」 when the library already holds it, and
 * 「題名で探す」 (Google Scholar in the default browser) when the reference names neither.
 */
export function ReferenceImportAction({
  identifiers,
  rawText,
  className,
  onDone,
}: {
  identifiers: BibliographicIdentifier[];
  /** The reference text, for the title search when there is no identifier. */
  rawText: string;
  className: string;
  onDone?: () => void;
}) {
  const papers = useLibraryCache((state) => state.papers);
  const existing = useMemo(() => findPaperByIdentifiers(papers, identifiers), [papers, identifiers]);
  const [busy, setBusy] = useState(() => inFlight.has(keyOf(identifiers)));

  const searchable = useMemo(() => identifiers.length === 0 && guessReferenceTitle(rawText) != null, [identifiers, rawText]);
  if (identifiers.length === 0) {
    if (!searchable) return null;
    return <ReferenceTitleSearch rawText={rawText} className={className} onDone={onDone} />;
  }
  if (existing) {
    return (
      <button
        type="button"
        className={className}
        onClick={() => {
          onDone?.();
          openPaper(existing.id);
        }}
      >
        ライブラリで開く
      </button>
    );
  }
  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      aria-busy={busy}
      onClick={() => {
        setBusy(true);
        importCitedWork(identifiers, () => setBusy(false));
        onDone?.();
      }}
    >
      {busy ? "PDF を取得中…" : "ライブラリに追加"}
    </button>
  );
}

/** Google Scholar search for a reference that has no DOI / arXiv id, opened in the default browser. */
export function scholarSearchUrl(title: string): string {
  return `https://scholar.google.com/scholar?q=${encodeURIComponent(`"${title}"`)}`;
}

function ReferenceTitleSearch({ rawText, className, onDone }: { rawText: string; className: string; onDone?: () => void }) {
  const title = guessReferenceTitle(rawText);
  if (!title) return null;
  return (
    <button
      type="button"
      className={className}
      title="この参考文献の題名を Google Scholar で検索します（ブラウザで開く）"
      onClick={() => {
        onDone?.();
        void openExternalUrl(scholarSearchUrl(title)).catch((cause: unknown) => {
          showToast({ kind: "error", message: cause instanceof Error ? cause.message : "ブラウザで開けませんでした" });
        });
      }}
    >
      題名で探す
    </button>
  );
}
