import { useCallback, useEffect, useRef, useState } from "react";
import { INSPECTOR_ON_GROUND_QUERY, INSPECTOR_SLOT_ID, SPLIT_INSPECTOR_SLOT_ID } from "../../shell/inspectorSlot";
import { useAppStore } from "../../../stores/appStore";
import { resolveReaderInspector, type ReaderInspectorState } from "../../../utils/readerRightPanel";

/** Which inspector tab is open, and where it is drawn (the ground slot beside the card, or inside it). */
export function useReaderInspector(inPane: boolean) {
  const displaySettings = useAppStore((s) => s.displaySettings);
  // Wide windows draw the inspector on the ground beside the card (AppShell slot, present only after the
  // first commit); narrow ones keep it inside the card as an overlay so it never covers the toolbar.
  // The split pane keeps its inspector inside its own half; only the main pane uses the ground.
  const [inspectorSlot, setInspectorSlot] = useState<HTMLElement | null>(() =>
    window.matchMedia(INSPECTOR_ON_GROUND_QUERY).matches ? document.getElementById(inPane ? SPLIT_INSPECTOR_SLOT_ID : INSPECTOR_SLOT_ID) : null
  );
  const [wideAtMount] = useState(() => window.matchMedia(INSPECTOR_ON_GROUND_QUERY).matches);
  const setDisplaySettings = useAppStore((s) => s.setDisplaySettings);
  // The split pane's inspector is its own (starts closed) so it never toggles the main pane's.
  const [paneInspector, setPaneInspector] = useState<ReaderInspectorState>(() => ({
    ...resolveReaderInspector(displaySettings.readerInspector, false),
    open: false,
  }));
  const inspector = inPane ? paneInspector : resolveReaderInspector(displaySettings.readerInspector, wideAtMount);
  const inspectorRef = useRef(inspector);
  inspectorRef.current = inspector;
  const setInspector = useCallback(
    (update: (current: ReaderInspectorState) => ReaderInspectorState) => {
      if (inPane) setPaneInspector(update(inspectorRef.current));
      else setDisplaySettings({ readerInspector: update(inspectorRef.current) });
    },
    [inPane, setDisplaySettings]
  );
  useEffect(() => {
    const wide = window.matchMedia(INSPECTOR_ON_GROUND_QUERY);
    const slotId = inPane ? SPLIT_INSPECTOR_SLOT_ID : INSPECTOR_SLOT_ID;
    const sync = () => setInspectorSlot(wide.matches ? document.getElementById(slotId) : null);
    sync();
    wide.addEventListener("change", sync);
    return () => wide.removeEventListener("change", sync);
  }, [inPane]);

  return { inspector, setInspector, inspectorSlot };
}
