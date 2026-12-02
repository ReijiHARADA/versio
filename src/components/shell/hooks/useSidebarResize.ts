import { useCallback, useEffect, useRef, useState } from "react";
import { clampSidebarWidth, DEFAULT_SIDEBAR_WIDTH, useAppStore } from "../../../stores/appStore";

/**
 * Drag-to-resize for the sidebar edge. The width is a local draft while dragging
 * and is saved to display settings on release; double-click resets it.
 */
export function useSidebarResize() {
  const storedWidth = useAppStore((state) => state.displaySettings.sidebarWidth);
  const setDisplaySettings = useAppStore((state) => state.setDisplaySettings);
  const [draftWidth, setDraftWidth] = useState<number | null>(null);
  const [resizing, setResizing] = useState(false);
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const draftWidthRef = useRef<number | null>(null);

  const width = clampSidebarWidth(draftWidth ?? storedWidth ?? DEFAULT_SIDEBAR_WIDTH);
  draftWidthRef.current = draftWidth;

  useEffect(() => {
    if (!resizing) return;

    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const next = clampSidebarWidth(drag.startWidth + (event.clientX - drag.startX));
      draftWidthRef.current = next;
      setDraftWidth(next);
    };

    const onUp = () => {
      const draft = draftWidthRef.current;
      dragRef.current = null;
      setResizing(false);
      if (draft != null) {
        setDisplaySettings({ sidebarWidth: clampSidebarWidth(draft) });
        setDraftWidth(null);
      }
      document.body.style.removeProperty("cursor");
      document.body.style.removeProperty("user-select");
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [resizing, setDisplaySettings]);

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      dragRef.current = { startX: event.clientX, startWidth: width };
      draftWidthRef.current = width;
      setDraftWidth(width);
      setResizing(true);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    },
    [width]
  );

  const onDoubleClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      setDraftWidth(null);
      setDisplaySettings({ sidebarWidth: DEFAULT_SIDEBAR_WIDTH });
    },
    [setDisplaySettings]
  );

  return { width, resizing, onPointerDown, onDoubleClick };
}
