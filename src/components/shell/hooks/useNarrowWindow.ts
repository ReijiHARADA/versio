import { useSyncExternalStore } from "react";

/** Below this window width the sidebar always collapses and opens on hover. */
const NARROW_WINDOW_QUERY = "(max-width: 1023px)";

function subscribeNarrow(onChange: () => void) {
  const query = window.matchMedia(NARROW_WINDOW_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function isNarrowWindow() {
  return window.matchMedia(NARROW_WINDOW_QUERY).matches;
}

export function useNarrowWindow(): boolean {
  return useSyncExternalStore(subscribeNarrow, isNarrowWindow);
}
