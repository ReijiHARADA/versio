/**
 * Browsers report "ResizeObserver loop completed with undelivered notifications" as a window error
 * when observers resize things within one frame (tab bar + split panes). It is harmless: the
 * remaining notifications arrive next frame. It must not replace the app with the boot error.
 */
export function isBenignWindowError(message: unknown): boolean {
  return typeof message === "string" && /^ResizeObserver loop (completed with undelivered notifications|limit exceeded)/.test(message);
}
