import { createContext, useContext } from "react";
import { useProjectStore } from "../../stores/projectStore";
import { useSplitView } from "../../stores/splitViewStore";

/** True inside the left split pane: papers opened there open in that pane (and its tab group). */
export const SplitPaneContext = createContext(false);
export const useInSplitPane = () => useContext(SplitPaneContext);

/** True when the title bar search drives this pane: always without a split, else only the pane
 *  the user last worked in. */
export function useSearchDrivesPane(): boolean {
  const inPane = useInSplitPane();
  const split = useSplitView((state) => state.tab != null);
  const leftFocused = useSplitView((state) => state.focus === "left");
  return !split || leftFocused === inPane;
}

/** The title bar search query for this pane ("" for the pane it does not drive). */
export function usePaneSearchQuery(): string {
  const query = useProjectStore((state) => state.searchQuery);
  return useSearchDrivesPane() ? query : "";
}
