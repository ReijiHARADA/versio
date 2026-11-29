import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  UploadIcon as Upload,
} from "@solar-icons/react/linear";
import {
  fileFromDroppedPath,
  pdfPaths,
  importWorkspaceNodeIdFromLocation,
  isPdfFile,
  tryStartPdfImport,
} from "../../services/pdfImport";
import { showToast } from "../../stores/toastStore";
import { isTauriApp } from "../../utils/serverReady";
import styles from "./PdfFileDropLayer.module.css";
import { Presence, MotionDiv } from "../ui/Presence";
import motion from "../../styles/motion.module.css";

/** Text fields keep their own paste. */
function isTextTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("input, textarea, [contenteditable='true']") != null;
}

function dragHasFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes("Files");
}

export function PdfFileDropLayer() {
  const location = useLocation();
  const [hovering, setHovering] = useState(false);
  const dragDepth = useRef(0);
  const locationRef = useRef(location);
  locationRef.current = location;

  const importDroppedFile = useCallback(async (file: File) => {
    const loc = locationRef.current;
    if (loc.pathname.startsWith("/import")) return;
    const workspaceNodeId = importWorkspaceNodeIdFromLocation(loc.pathname, loc.search);
    await tryStartPdfImport(file, { workspaceNodeId });
  }, []);

  /** Imports every dropped PDF in order; one unreadable file does not stop the rest. */
  const importDroppedPaths = useCallback(async (paths: string[]) => {
    for (const path of paths) {
      try {
        await importDroppedFile(await fileFromDroppedPath(path));
      } catch (error: unknown) {
        console.error("Failed to read dropped PDF:", error);
        showToast({ kind: "error", message: "読み込みに失敗しました" });
      }
    }
  }, [importDroppedFile]);

  useEffect(() => {
    if (!isTauriApp()) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;

    void (async () => {
      const { getCurrentWebview } = await import("@tauri-apps/api/webview");
      const stop = await getCurrentWebview().onDragDropEvent((event) => {
        const payload = event.payload;
        if (payload.type === "enter" || payload.type === "over") {
          setHovering(true);
          return;
        }
        if (payload.type === "leave") {
          setHovering(false);
          return;
        }
        setHovering(false);
        const paths = pdfPaths(payload.paths);
        if (!paths.length) {
          showToast({ kind: "error", message: "PDF形式ではありません" });
          return;
        }
        void importDroppedPaths(paths);
      });
      if (cancelled) {
        stop();
        return;
      }
      unlisten = stop;
    })();

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [importDroppedPaths]);

  // PDFs opened from Finder ("Open With") or `open -a Versio a.pdf b.pdf`.
  // Rust queues them (they can arrive before this mounts); drain on mount and on each signal.
  useEffect(() => {
    if (!isTauriApp()) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;

    const drain = async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      await importDroppedPaths(await invoke<string[]>("take_opened_pdfs"));
    };

    void (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      const stop = await listen("opened-pdfs", () => void drain());
      if (cancelled) {
        stop();
        return;
      }
      unlisten = stop;
      await drain();
    })();

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [importDroppedPaths]);

  // ⌘V with PDFs copied in Finder imports them (text fields keep their normal paste).
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (isTextTarget(event.target)) return;
      const files = Array.from(event.clipboardData?.files ?? []).filter(isPdfFile);
      if (!isTauriApp()) {
        if (!files.length) return;
        event.preventDefault();
        void (async () => {
          for (const file of files) await importDroppedFile(file);
        })();
        return;
      }
      void pasteNative();
    };
    // WKWebView hands over at most a file icon; read the copied file URLs natively. The menu's
    // ペースト may stay disabled outside text fields, so ⌘V is caught as a key as well; whichever
    // arrives first wins.
    let lastNativePaste = 0;
    const pasteNative = async () => {
      if (!isTauriApp() || Date.now() - lastNativePaste < 600) return;
      lastNativePaste = Date.now();
      const { invoke } = await import("@tauri-apps/api/core");
      const paths = await invoke<string[]>("clipboard_pdf_paths");
      if (paths.length) await importDroppedPaths(paths);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.metaKey || event.shiftKey || event.altKey || event.key.toLowerCase() !== "v") return;
      if (isTextTarget(event.target)) return;
      void pasteNative();
    };
    window.addEventListener("paste", onPaste);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [importDroppedFile, importDroppedPaths]);

  useEffect(() => {
    if (isTauriApp()) return;

    const onEnter = (event: DragEvent) => {
      if (!dragHasFiles(event)) return;
      event.preventDefault();
      dragDepth.current += 1;
      setHovering(true);
    };
    const onOver = (event: DragEvent) => {
      if (!dragHasFiles(event)) return;
      event.preventDefault();
    };
    const onLeave = (event: DragEvent) => {
      if (!dragHasFiles(event)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setHovering(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!dragHasFiles(event)) return;
      event.preventDefault();
      dragDepth.current = 0;
      setHovering(false);
      const files = Array.from(event.dataTransfer?.files ?? []).filter(isPdfFile);
      if (!files.length) {
        showToast({ kind: "error", message: "PDF形式ではありません" });
        return;
      }
      void (async () => {
        for (const file of files) await importDroppedFile(file);
      })();
    };

    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [importDroppedFile]);

  const show = hovering && !location.pathname.startsWith("/import");
  return (
    <Presence>
      {show && (
        <MotionDiv className={`${styles.overlay} ${motion.overlay}`} role="status">
          <Upload size={64} />
          <p>PDFをドロップしてインポート</p>
        </MotionDiv>
      )}
    </Presence>
  );
}
