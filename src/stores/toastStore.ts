import { create } from "zustand";

type ToastKind = "success" | "error" | "info";

type AppToast = {
  kind: ToastKind;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Runs when the toast times out or is pushed off the stack — not when dismissed via the action. */
  onExpire?: () => void;
};

export type StackedToast = AppToast & { id: number };

/** Toasts kept on screen at once; a newer one pushes the oldest off (committing its onExpire). */
export const MAX_TOASTS = 3;
const durationFor = (toast: AppToast) => (toast.onAction ? 6000 : 3200);

type ToastState = {
  /** Front first. */
  toasts: StackedToast[];
  showToast: (toast: AppToast) => void;
  /** Removes a toast without running its onExpire (action taken / closed by hand). */
  dismissToast: (id: number) => void;
  /** Dismisses the front toast (kept for callers that only know "the" toast). */
  clearToast: () => void;
  /** Click on the stack: a toast behind comes forward; the front one goes to the back. */
  cycleToast: (id: number) => void;
  /** Hovering the stack holds every timer; leaving restarts them with the time they had left. */
  setPaused: (paused: boolean) => void;
};

let nextId = 1;
const timers = new Map<number, ReturnType<typeof setTimeout>>();
/** Remaining ms per toast while paused, or the deadline (epoch ms) while running. */
const deadlines = new Map<number, number>();
const remaining = new Map<number, number>();
let paused = false;

function stopTimer(id: number) {
  const timer = timers.get(id);
  if (timer) clearTimeout(timer);
  timers.delete(id);
}

function forget(id: number) {
  stopTimer(id);
  deadlines.delete(id);
  remaining.delete(id);
}

export const useToastStore = create<ToastState>((set, get) => {
  const expire = (id: number) => {
    const toast = get().toasts.find((item) => item.id === id);
    forget(id);
    set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) }));
    toast?.onExpire?.();
  };
  const startTimer = (id: number, ms: number) => {
    stopTimer(id);
    deadlines.set(id, Date.now() + ms);
    timers.set(id, setTimeout(() => expire(id), ms));
  };

  return {
    toasts: [],
    showToast: (toast) => {
      const id = nextId++;
      const overflow = get().toasts.slice(MAX_TOASTS - 1);
      set((state) => ({ toasts: [{ ...toast, id }, ...state.toasts.slice(0, MAX_TOASTS - 1)] }));
      for (const old of overflow) {
        forget(old.id);
        old.onExpire?.();
      }
      if (paused) remaining.set(id, durationFor(toast));
      else startTimer(id, durationFor(toast));
    },
    dismissToast: (id) => {
      forget(id);
      set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) }));
    },
    clearToast: () => {
      const front = get().toasts[0];
      if (front) get().dismissToast(front.id);
    },
    cycleToast: (id) =>
      set((state) => {
        const index = state.toasts.findIndex((item) => item.id === id);
        if (index < 0 || state.toasts.length < 2) return state;
        const rest = state.toasts.filter((item) => item.id !== id);
        return { toasts: index === 0 ? [...rest, state.toasts[0]] : [state.toasts[index], ...rest] };
      }),
    setPaused: (next) => {
      if (paused === next) return;
      paused = next;
      for (const { id } of get().toasts) {
        if (next) {
          remaining.set(id, Math.max(0, (deadlines.get(id) ?? Date.now()) - Date.now()));
          stopTimer(id);
        } else {
          // A beat of grace after the pointer leaves, so a toast never vanishes under it.
          startTimer(id, Math.max(1200, remaining.get(id) ?? 1200));
          remaining.delete(id);
        }
      }
    },
  };
});

export function showToast(toast: AppToast): void {
  useToastStore.getState().showToast(toast);
}
