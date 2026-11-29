import type { Ref } from "react";

/** Hidden multi-select PDF picker opened through `inputRef.current.click()`. Resets its value so the same files can be picked again. */
export function PdfFileInput({
  inputRef,
  onFiles,
  testId,
}: {
  inputRef: Ref<HTMLInputElement>;
  onFiles: (files: File[]) => void;
  testId?: string;
}) {
  return (
    <input
      ref={inputRef}
      type="file"
      accept="application/pdf,.pdf"
      multiple
      data-testid={testId}
      aria-label="PDFファイルを選択"
      hidden
      onChange={(event) => {
        const files = Array.from(event.target.files ?? []);
        if (files.length) onFiles(files);
        event.target.value = "";
      }}
    />
  );
}
