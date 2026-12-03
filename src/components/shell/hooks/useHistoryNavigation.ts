import { useEffect, useRef } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";

/**
 * Back / forward availability for the HashRouter history, plus ⌘[ / ⌘] shortcuts.
 * HashRouter stores the entry index in history.state.idx; the furthest one reached
 * after the last PUSH is what "forward" can return to.
 */
export function useHistoryNavigation() {
  const navigate = useNavigate();
  const location = useLocation();
  const navigationType = useNavigationType();
  const historyIdx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
  const maxHistoryIdx = useRef(historyIdx);
  if (navigationType === "PUSH") maxHistoryIdx.current = historyIdx;
  else maxHistoryIdx.current = Math.max(maxHistoryIdx.current, historyIdx);
  void location; // re-render on every navigation so the idx above stays current

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return;
      if (e.key === "[") navigate(-1);
      else if (e.key === "]") navigate(1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  return {
    canGoBack: historyIdx > 0,
    canGoForward: historyIdx < maxHistoryIdx.current,
    goBack: () => navigate(-1),
    goForward: () => navigate(1),
  };
}
