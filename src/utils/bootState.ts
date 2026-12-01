/**
 * Whether the app has rendered once. Before that an uncaught error means startup failed and the
 * window shows it; after that a failed background task (a save, a translation) must not replace
 * the whole UI, so it is logged and shown as a toast instead.
 */
let booted = false;

export function markBooted(): void {
  booted = true;
}

export function isBooted(): boolean {
  return booted;
}
